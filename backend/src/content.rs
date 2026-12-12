use crate::{
    domain::*,
    error::{Error, Result},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Postgres, Row, Transaction};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

pub fn digest(value: &Value) -> Result<String> {
    Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(value)?)))
}

fn invalid(s: impl Into<String>) -> Error {
    Error::Invalid(s.into())
}

type KnownItems = HashMap<String, (String, String, Option<i32>)>;

fn validate_entries(entries: &[Entry]) -> Result<()> {
    if entries.is_empty() {
        return Err(invalid("package or bundle requires at least one entry"));
    }
    let mut ids = HashSet::new();
    for entry in entries {
        entry.document.validate().map_err(invalid)?;
        if !ids.insert(&entry.document.id) {
            return Err(invalid("duplicate content ID"));
        }
    }
    Ok(())
}

async fn sync_content_items(
    tx: &mut Transaction<'_, Postgres>,
    package_id: &str,
    entries: &[Entry],
) -> Result<KnownItems> {
    let rows = sqlx::query("SELECT id, kind, package_id, current_revision FROM content_items")
        .fetch_all(&mut **tx)
        .await?;
    let mut known: KnownItems = rows
        .iter()
        .map(|r| {
            (
                r.get("id"),
                (
                    r.get("kind"),
                    r.get("package_id"),
                    r.get("current_revision"),
                ),
            )
        })
        .collect();

    for entry in entries {
        let doc = &entry.document;
        if let Some((kind, owner, _)) = known.get(&doc.id) {
            if kind != doc.data.kind() || owner != package_id {
                return Err(Error::Conflict(format!(
                    "identity/kind/package conflict: {}",
                    doc.id
                )));
            }
        } else {
            if entry.expected_revision.is_some() {
                return Err(Error::Conflict(format!(
                    "missing base revision for {}",
                    doc.id
                )));
            }
            sqlx::query("INSERT INTO content_items(id, package_id, kind) VALUES ($1, $2, $3)")
                .bind(&doc.id)
                .bind(package_id)
                .bind(doc.data.kind())
                .execute(&mut **tx)
                .await?;
            known.insert(
                doc.id.clone(),
                (doc.data.kind().into(), package_id.into(), None),
            );
        }
    }
    Ok(known)
}

fn validate_entry_references(entries: &[Entry], known: &KnownItems) -> Result<()> {
    for entry in entries {
        let doc = &entry.document;
        for link in doc.references() {
            if !known.contains_key(&link.target_id) {
                return Err(invalid(format!(
                    "{} references unknown {}",
                    doc.id, link.target_id
                )));
            }
        }
        for (id, kinds) in doc.typed_references() {
            if !known
                .get(id)
                .is_some_and(|(k, _, _)| kinds.contains(&k.as_str()))
            {
                return Err(invalid(format!(
                    "{} has incompatible reference {}",
                    doc.id, id
                )));
            }
        }
    }
    Ok(())
}

async fn write_revisions(
    tx: &mut Transaction<'_, Postgres>,
    entries: &[Entry],
    known: &KnownItems,
    provenance: &Value,
) -> Result<(usize, usize)> {
    let mut changed = 0;
    let mut unchanged = 0;

    for entry in entries {
        let doc = &entry.document;
        let value = serde_json::to_value(doc)?;
        let hash = digest(&value)?;
        let current = known[&doc.id].2;

        if let Some(rev) = current {
            let old: String = sqlx::query_scalar(
                "SELECT digest FROM content_revisions WHERE item_id = $1 AND revision = $2",
            )
            .bind(&doc.id)
            .bind(rev)
            .fetch_one(&mut **tx)
            .await?;
            if hash == old {
                unchanged += 1;
                continue;
            }
            if entry.expected_revision != Some(rev) {
                return Err(Error::Conflict(format!(
                    "{} requires expected_revision {}",
                    doc.id, rev
                )));
            }
        }

        let rev = current.unwrap_or(0) + 1;
        sqlx::query(
            "INSERT INTO content_revisions(item_id, revision, document, digest, search_text, provenance) \
             VALUES ($1, $2, $3, $4, $5, $6)",
        )
        .bind(&doc.id)
        .bind(rev)
        .bind(value)
        .bind(hash)
        .bind(doc.search_text())
        .bind(provenance)
        .execute(&mut **tx)
        .await?;

        for link in doc.references() {
            sqlx::query(
                "INSERT INTO content_links(source_id, source_revision, target_id, relation) \
                 VALUES ($1, $2, $3, $4)",
            )
            .bind(&doc.id)
            .bind(rev)
            .bind(link.target_id)
            .bind(link.relation.as_str())
            .execute(&mut **tx)
            .await?;
        }

        sqlx::query("UPDATE content_items SET current_revision = $2 WHERE id = $1")
            .bind(&doc.id)
            .bind(rev)
            .execute(&mut **tx)
            .await?;
        changed += 1;
    }

    Ok((changed, unchanged))
}

async fn validate_objective_references(tx: &mut Transaction<'_, Postgres>) -> Result<()> {
    let docs =
        sqlx::query("SELECT document FROM published_content WHERE kind IN ('topic', 'question')")
            .fetch_all(&mut **tx)
            .await?;
    let mut objective_map: HashMap<String, HashSet<String>> = HashMap::new();
    let mut targets = Vec::new();

    for row in docs {
        let doc: Document = serde_json::from_value(row.get("document"))?;
        match doc.data {
            Content::Topic { objectives, .. } => {
                objective_map.insert(doc.id, objectives.into_iter().map(|o| o.id).collect());
            }
            Content::Question { targets: t, .. } => targets.extend(t),
            _ => {}
        }
    }

    for target in targets {
        if let Some(objective_id) = target.objective_id
            && !objective_map
                .get(&target.item_id)
                .is_some_and(|set| set.contains(&objective_id))
        {
            return Err(invalid(format!(
                "invalid objective {} on {}",
                objective_id, target.item_id
            )));
        }
    }
    Ok(())
}

async fn publish_entries_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    pkg: &Package,
    provenance: &RevisionProvenance,
) -> Result<(usize, usize)> {
    if pkg.schema_version != 1 || !valid_id(&pkg.id) || pkg.title.trim().is_empty() {
        return Err(invalid("invalid package manifest"));
    }
    validate_entries(&pkg.entries)?;
    // Serialize imports to prevent graph validation races and conflicting ID creation.
    sqlx::query("SELECT pg_advisory_xact_lock(6185432)")
        .execute(&mut **tx)
        .await?;
    sqlx::query(
        "INSERT INTO content_packages(id, title, version) VALUES ($1, $2, $3) \
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, version = excluded.version, updated_at = now()",
    )
    .bind(&pkg.id)
    .bind(&pkg.title)
    .bind(&pkg.version)
    .execute(&mut **tx)
    .await?;

    let known = sync_content_items(tx, &pkg.id, &pkg.entries).await?;
    validate_entry_references(&pkg.entries, &known)?;
    let prov_json = serde_json::to_value(provenance)?;
    let counts = write_revisions(tx, &pkg.entries, &known, &prov_json).await?;

    let edges: Vec<(String, String)> = sqlx::query_as(
        "SELECT l.source_id, l.target_id \
         FROM content_links l \
         JOIN content_items i ON i.id = l.source_id AND i.current_revision = l.source_revision \
         WHERE l.relation = 'prerequisite'",
    )
    .fetch_all(&mut **tx)
    .await?;
    check_acyclic(&edges).map_err(invalid)?;
    validate_objective_references(tx).await?;
    Ok(counts)
}

fn parse_draft_entries(payload: &Value, overrides: Option<Vec<Entry>>) -> Result<Vec<Entry>> {
    if let Some(entries) = overrides {
        return Ok(entries);
    }
    if let Some(entries) = payload.get("entries") {
        return Ok(serde_json::from_value(entries.clone())?);
    }
    if let Some(entry) = payload.get("entry") {
        let single: Entry = serde_json::from_value(entry.clone())?;
        return Ok(vec![single]);
    }
    Err(invalid("draft does not contain any content entries"))
}

async fn resolve_package_metadata(
    tx: &mut Transaction<'_, Postgres>,
    package_id: &str,
    payload: &Value,
) -> Result<(String, String)> {
    let existing: Option<(String, String)> =
        sqlx::query_as("SELECT title, version FROM content_packages WHERE id = $1")
            .bind(package_id)
            .fetch_optional(&mut **tx)
            .await?;
    let title = payload
        .get("package_title")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .map(str::to_owned)
        .or_else(|| existing.as_ref().map(|(t, _)| t.clone()))
        .unwrap_or_else(|| package_id.to_owned());
    let version = payload
        .get("package_version")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .map(str::to_owned)
        .or_else(|| existing.map(|(_, v)| v))
        .unwrap_or_else(|| "0.1.0".into());
    Ok((title, version))
}

#[derive(Clone)]
pub struct Store {
    pub pool: PgPool,
}

impl Store {
    pub async fn get_doc(&self, id: &str) -> Result<(i32, Document)> {
        let row = sqlx::query("SELECT revision, document FROM published_content WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?
            .ok_or_else(|| Error::Missing(id.into()))?;
        Ok((
            row.try_get("revision")?,
            serde_json::from_value(row.try_get("document")?)?,
        ))
    }

    pub async fn get(&self, id: &str) -> Result<Value> {
        let row = sqlx::query(
            "SELECT revision, document, provenance, package_id FROM published_content WHERE id = $1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?
        .ok_or_else(|| Error::Missing(id.into()))?;
        let revision: i32 = row.try_get("revision")?;
        let doc: Document = serde_json::from_value(row.try_get("document")?)?;
        let provenance: Value = row.try_get("provenance")?;
        let package_id: String = row.try_get("package_id")?;

        let links = sqlx::query(
            "SELECT l.source_id, l.relation, p.document->>'title' AS title, p.kind \
             FROM content_links l \
             JOIN published_content p ON p.id = l.source_id AND p.revision = l.source_revision \
             WHERE l.target_id = $1 AND p.kind <> 'question' \
             ORDER BY title",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await?;
        let backlinks: Vec<_> = links
            .iter()
            .map(|r| {
                json!({
                    "id": r.get::<String, _>("source_id"),
                    "relation": r.get::<String, _>("relation"),
                    "title": r.get::<String, _>("title"),
                    "kind": r.get::<String, _>("kind")
                })
            })
            .collect();
        let outgoing: Vec<_> = doc.references().into_iter().collect();
        Ok(json!({
            "revision": revision,
            "package_id": package_id,
            "provenance": provenance,
            "document": doc.public(),
            "backlinks": backlinks,
            "links": outgoing
        }))
    }

    pub async fn search(&self, q: &str, kind: Option<&str>, tag: Option<&str>) -> Result<Value> {
        let rows = sqlx::query(
            "SELECT id, package_id, kind, revision, \
                    document->>'title' AS title, \
                    document->>'summary' AS summary, \
                    coalesce(document->'tags', '[]'::jsonb) AS tags \
             FROM published_content \
             WHERE kind <> 'question' \
               AND ($2::text IS NULL OR kind = $2) \
               AND ($3::text IS NULL OR (document->'tags') ? $3) \
               AND ($1 = '' OR search_vector @@ websearch_to_tsquery('english', $1) \
                    OR strpos(lower(document->>'title'), lower($1)) > 0 \
                    OR strpos(lower(id), lower($1)) > 0) \
             ORDER BY CASE WHEN $1 = '' THEN 0 ELSE ts_rank(search_vector, websearch_to_tsquery('english', $1)) END DESC, title \
             LIMIT 200",
        )
        .bind(q)
        .bind(kind)
        .bind(tag)
        .fetch_all(&self.pool)
        .await?;
        let items: Vec<_> = rows
            .iter()
            .map(|r| {
                json!({
                    "id": r.get::<String, _>("id"),
                    "package_id": r.get::<String, _>("package_id"),
                    "kind": r.get::<String, _>("kind"),
                    "revision": r.get::<i32, _>("revision"),
                    "title": r.get::<String, _>("title"),
                    "summary": r.get::<String, _>("summary"),
                    "tags": r.get::<Value, _>("tags")
                })
            })
            .collect();
        Ok(json!(items))
    }

    pub async fn inventory(&self, package_id: Option<&str>, kind: Option<&str>) -> Result<Value> {
        let rows = sqlx::query(
            "SELECT id, package_id, kind, revision, document \
             FROM published_content \
             WHERE ($1::text IS NULL OR package_id = $1) \
               AND ($2::text IS NULL OR kind = $2) \
             ORDER BY kind, id \
             LIMIT 500",
        )
        .bind(package_id)
        .bind(kind)
        .fetch_all(&self.pool)
        .await?;

        let mut items = Vec::with_capacity(rows.len());
        for row in rows {
            let doc: Document = serde_json::from_value(row.get("document"))?;
            let mut entry = json!({
                "id": doc.id,
                "package_id": row.get::<String, _>("package_id"),
                "kind": row.get::<String, _>("kind"),
                "revision": row.get::<i32, _>("revision"),
                "title": doc.title,
                "summary": doc.summary,
                "tags": doc.tags,
            });
            if let Content::Topic {
                objectives, depth, ..
            } = doc.data
            {
                entry["objectives"] = serde_json::to_value(objectives)?;
                entry["depth"] = json!(depth);
            } else if let Content::Path {
                primary, branches, ..
            } = doc.data
            {
                entry["primary"] = json!(primary);
                entry["branches"] = serde_json::to_value(branches)?;
            }
            items.push(entry);
        }
        Ok(json!({ "packages": self.packages().await?, "items": items }))
    }

    pub async fn import(&self, pkg: Package) -> Result<Value> {
        let provenance = RevisionProvenance::authoring("cli", "import");
        self.import_with_provenance(pkg, &provenance).await
    }

    pub async fn import_with_provenance(
        &self,
        pkg: Package,
        provenance: &RevisionProvenance,
    ) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        let (changed, unchanged) = publish_entries_in_tx(&mut tx, &pkg, provenance).await?;
        tx.commit().await?;
        Ok(json!({
            "package_id": pkg.id,
            "changed": changed,
            "unchanged": unchanged
        }))
    }

    pub async fn publish_draft(
        &self,
        user: &str,
        draft_id: Uuid,
        override_entries: Option<Vec<Entry>>,
        rationale_override: Option<&str>,
    ) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        let row = sqlx::query(
            "SELECT session_id, payload, source FROM learning_artifacts \
             WHERE id = $1 AND learner_id = $2 AND kind = 'content_draft' AND status = 'open' \
             FOR UPDATE",
        )
        .bind(draft_id)
        .bind(user)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| Error::Missing("open content draft".into()))?;

        let session_id: Option<Uuid> = row.try_get("session_id")?;
        let payload: Value = row.try_get("payload")?;
        let source_val: Value = row.try_get("source")?;
        let package_id = payload
            .get("package_id")
            .and_then(Value::as_str)
            .filter(|s| valid_id(s))
            .ok_or_else(|| invalid("draft missing valid package_id"))?;

        let entries = parse_draft_entries(&payload, override_entries)?;
        let (title, version) = resolve_package_metadata(&mut tx, package_id, &payload).await?;
        let citations: Vec<String> = payload
            .get("citations")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default();
        let rationale = rationale_override.map(str::to_owned).or_else(|| {
            payload
                .get("rationale")
                .and_then(Value::as_str)
                .map(str::to_owned)
        });

        let provenance = RevisionProvenance {
            actor: user.to_owned(),
            kind: "draft_promotion".into(),
            provider: source_val
                .get("provider")
                .and_then(Value::as_str)
                .map(str::to_owned),
            rationale,
            citations,
            draft_id: Some(draft_id.to_string()),
        };

        let pkg = Package {
            schema_version: 1,
            id: package_id.to_owned(),
            title,
            version,
            entries,
        };
        let (changed, unchanged) = publish_entries_in_tx(&mut tx, &pkg, &provenance).await?;

        sqlx::query(
            "UPDATE learning_artifacts SET status = 'accepted', updated_at = now() \
             WHERE id = $1 AND learner_id = $2",
        )
        .bind(draft_id)
        .bind(user)
        .execute(&mut *tx)
        .await?;

        let mut branch_proposal_id: Option<Uuid> = None;
        if let Some(bp_val) = payload.get("branch_proposal").filter(|v| !v.is_null()) {
            let bp: BranchProposalInput = serde_json::from_value(bp_val.clone())?;
            let new_id = Uuid::new_v4();
            sqlx::query(
                "INSERT INTO learning_artifacts \
                 (id, learner_id, session_id, target_id, related_ids, kind, title, body, payload, source) \
                 VALUES ($1, $2, $3, $4, $5, 'path_proposal', $6, $7, $8, $9)",
            )
            .bind(new_id)
            .bind(user)
            .bind(session_id)
            .bind(&bp.path_id)
            .bind(&bp.branch.topics)
            .bind(&bp.branch.title)
            .bind(&bp.branch.description)
            .bind(serde_json::to_value(&bp.branch)?)
            .bind(&source_val)
            .execute(&mut *tx)
            .await?;
            branch_proposal_id = Some(new_id);
        }

        tx.commit().await?;
        Ok(json!({
            "published": true,
            "draft_id": draft_id,
            "package_id": pkg.id,
            "changed": changed,
            "unchanged": unchanged,
            "branch_proposal_id": branch_proposal_id
        }))
    }

    pub async fn export(&self, id: &str) -> Result<Package> {
        let pkg = sqlx::query("SELECT title, version FROM content_packages WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?
            .ok_or_else(|| Error::Missing(id.into()))?;
        let rows = sqlx::query(
            "SELECT document, revision FROM published_content WHERE package_id = $1 ORDER BY id",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await?;
        let entries = rows
            .into_iter()
            .map(|r| {
                Ok(Entry {
                    expected_revision: Some(r.get("revision")),
                    document: serde_json::from_value(r.get("document"))?,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        Ok(Package {
            schema_version: 1,
            id: id.into(),
            title: pkg.get("title"),
            version: pkg.get("version"),
            entries,
        })
    }

    pub async fn packages(&self) -> Result<Value> {
        let rows: Vec<(String, String, String, i64)> = sqlx::query_as(
            "SELECT p.id, p.title, p.version, count(i.id) AS item_count \
             FROM content_packages p \
             LEFT JOIN content_items i ON i.package_id = p.id \
             GROUP BY p.id, p.title, p.version \
             ORDER BY p.title",
        )
        .fetch_all(&self.pool)
        .await?;
        let items: Vec<_> = rows
            .into_iter()
            .map(|(id, title, version, item_count)| {
                json!({ "id": id, "title": title, "version": version, "item_count": item_count })
            })
            .collect();
        Ok(json!(items))
    }
}
