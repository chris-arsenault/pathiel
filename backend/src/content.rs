use crate::{
    domain::*,
    error::{Error, Result},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Postgres, Row, Transaction};
use std::collections::{HashMap, HashSet};

pub fn digest(value: &Value) -> Result<String> {
    Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(value)?)))
}

fn invalid(s: impl Into<String>) -> Error {
    Error::Invalid(s.into())
}

type KnownItems = HashMap<String, (String, String, Option<i32>)>;

fn validate_package_entries(pkg: &Package) -> Result<()> {
    if pkg.schema_version != 1
        || !valid_id(&pkg.id)
        || pkg.entries.is_empty()
        || pkg.title.trim().is_empty()
    {
        return Err(invalid("invalid package manifest"));
    }
    let mut ids = HashSet::new();
    for entry in &pkg.entries {
        entry.document.validate().map_err(invalid)?;
        if !ids.insert(&entry.document.id) {
            return Err(invalid("duplicate content ID"));
        }
    }
    Ok(())
}

async fn sync_content_items(
    tx: &mut Transaction<'_, Postgres>,
    pkg: &Package,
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

    for entry in &pkg.entries {
        let doc = &entry.document;
        if let Some((kind, owner, _)) = known.get(&doc.id) {
            if kind != doc.data.kind() || owner != &pkg.id {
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
                .bind(&pkg.id)
                .bind(doc.data.kind())
                .execute(&mut **tx)
                .await?;
            known.insert(
                doc.id.clone(),
                (doc.data.kind().into(), pkg.id.clone(), None),
            );
        }
    }
    Ok(known)
}

fn validate_package_references(pkg: &Package, known: &KnownItems) -> Result<()> {
    for entry in &pkg.entries {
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
            "INSERT INTO content_revisions(item_id, revision, document, digest, search_text) VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(&doc.id)
        .bind(rev)
        .bind(value)
        .bind(hash)
        .bind(doc.search_text())
        .execute(&mut **tx)
        .await?;

        for link in doc.references() {
            sqlx::query(
                "INSERT INTO content_links(source_id, source_revision, target_id, relation) VALUES ($1, $2, $3, $4)",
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
        let (revision, doc) = self.get_doc(id).await?;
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
            "document": doc.public(),
            "backlinks": backlinks,
            "links": outgoing
        }))
    }

    pub async fn search(&self, q: &str, kind: Option<&str>) -> Result<Value> {
        let rows = sqlx::query(
            "SELECT id, kind, revision, document->>'title' AS title, document->>'summary' AS summary \
             FROM published_content \
             WHERE kind <> 'question' \
               AND ($2::text IS NULL OR kind = $2) \
               AND ($1 = '' OR search_vector @@ websearch_to_tsquery('english', $1) \
                    OR strpos(lower(document->>'title'), lower($1)) > 0) \
             ORDER BY CASE WHEN $1 = '' THEN 0 ELSE ts_rank(search_vector, websearch_to_tsquery('english', $1)) END DESC, title \
             LIMIT 150",
        )
        .bind(q)
        .bind(kind)
        .fetch_all(&self.pool)
        .await?;
        let items: Vec<_> = rows
            .iter()
            .map(|r| {
                json!({
                    "id": r.get::<String, _>("id"),
                    "kind": r.get::<String, _>("kind"),
                    "revision": r.get::<i32, _>("revision"),
                    "title": r.get::<String, _>("title"),
                    "summary": r.get::<String, _>("summary")
                })
            })
            .collect();
        Ok(json!(items))
    }

    pub async fn import(&self, pkg: Package) -> Result<Value> {
        validate_package_entries(&pkg)?;
        let mut tx = self.pool.begin().await?;
        // Serialize imports to prevent graph validation races and conflicting ID creation.
        sqlx::query("SELECT pg_advisory_xact_lock(6185432)")
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "INSERT INTO content_packages(id, title, version) VALUES ($1, $2, $3) \
             ON CONFLICT(id) DO UPDATE SET title = excluded.title, version = excluded.version, updated_at = now()",
        )
        .bind(&pkg.id)
        .bind(&pkg.title)
        .bind(&pkg.version)
        .execute(&mut *tx)
        .await?;

        let known = sync_content_items(&mut tx, &pkg).await?;
        validate_package_references(&pkg, &known)?;
        let (changed, unchanged) = write_revisions(&mut tx, &pkg.entries, &known).await?;

        let edges: Vec<(String, String)> = sqlx::query_as(
            "SELECT l.source_id, l.target_id \
             FROM content_links l \
             JOIN content_items i ON i.id = l.source_id AND i.current_revision = l.source_revision \
             WHERE l.relation = 'prerequisite'",
        )
        .fetch_all(&mut *tx)
        .await?;
        check_acyclic(&edges).map_err(invalid)?;
        validate_objective_references(&mut tx).await?;

        tx.commit().await?;
        Ok(json!({
            "package_id": pkg.id,
            "changed": changed,
            "unchanged": unchanged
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
        let rows: Vec<(String, String, String)> =
            sqlx::query_as("SELECT id, title, version FROM content_packages ORDER BY title")
                .fetch_all(&self.pool)
                .await?;
        let items: Vec<_> = rows
            .into_iter()
            .map(|(id, title, version)| json!({ "id": id, "title": title, "version": version }))
            .collect();
        Ok(json!(items))
    }
}
