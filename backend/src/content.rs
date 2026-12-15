use crate::{
    domain::*,
    error::{Error, Result},
    widget_compiler::{CompiledWidget, compile_widget},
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

/// A body whose blocks do not nest or close cannot be published; the author gets every line to fix.
fn check_blocks(document: &Document) -> Result<()> {
    let problems = crate::markdown_blocks::parse(&document.body).problems;
    if problems.is_empty() {
        return Ok(());
    }
    Err(Error::MarkdownBlocks {
        item_id: document.id.clone(),
        problems: problems.iter().map(|p| p.to_json()).collect(),
    })
}

fn validate_upsert_items(items: &[UpsertItem]) -> Result<()> {
    if items.is_empty() {
        return Err(invalid("at least one item is required"));
    }
    let mut ids = HashSet::new();
    for item in items {
        item.document.validate().map_err(invalid)?;
        check_blocks(&item.document)?;
        crate::instructional_design::check(&item.document)?;
        if !ids.insert(&item.document.id) {
            return Err(invalid(format!(
                "duplicate content ID: {}",
                item.document.id
            )));
        }
        if let Some(col) = &item.collection
            && !valid_id(col)
        {
            return Err(invalid(format!("invalid collection ID: {col}")));
        }
    }
    Ok(())
}

async fn ensure_collection_row(
    tx: &mut Transaction<'_, Postgres>,
    id: &str,
    title: &str,
    version: &str,
    overwrite_meta: bool,
) -> Result<()> {
    if overwrite_meta {
        sqlx::query(
            "INSERT INTO content_packages(id, title, version) VALUES ($1, $2, $3) \
             ON CONFLICT(id) DO UPDATE SET title = excluded.title, version = excluded.version, updated_at = now()",
        )
        .bind(id)
        .bind(title)
        .bind(version)
        .execute(&mut **tx)
        .await?;
    } else {
        sqlx::query(
            "INSERT INTO content_packages(id, title, version) VALUES ($1, $2, $3) \
             ON CONFLICT(id) DO NOTHING",
        )
        .bind(id)
        .bind(title)
        .bind(version)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}

async fn resolve_collection_for_new_item(
    tx: &mut Transaction<'_, Postgres>,
    item: &UpsertItem,
) -> Result<String> {
    if let Some(col) = &item.collection {
        ensure_collection_row(tx, col, col, "1.0.0", false).await?;
        return Ok(col.clone());
    }
    if let Some((prefix, _)) = item.document.id.split_once(':') {
        let matched: Option<String> = sqlx::query_scalar(
            "SELECT package_id FROM content_items WHERE id LIKE $1 || ':%' LIMIT 1",
        )
        .bind(prefix)
        .fetch_optional(&mut **tx)
        .await?;
        if let Some(col) = matched {
            return Ok(col);
        }
    }
    ensure_collection_row(tx, "library", "Personal Knowledge Library", "1.0.0", false).await?;
    Ok("library".into())
}

async fn sync_upsert_items(
    tx: &mut Transaction<'_, Postgres>,
    items: &[UpsertItem],
    enforce_collection_match: bool,
) -> Result<(KnownItems, HashMap<String, String>)> {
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
    // Existing IDs with no published revision are reserved for history.
    // New items in this transaction are added to the reference map below.
    for item in items {
        if let Some((_, _, None)) = known.get(&item.document.id) {
            return Err(Error::DeletedId(item.document.id.clone()));
        }
    }
    known.retain(|_, (_, _, revision)| revision.is_some());
    let mut item_collections = HashMap::with_capacity(items.len());

    for item in items {
        let doc = &item.document;
        if let Some((kind, owner, _)) = known.get(&doc.id) {
            let col_mismatch =
                enforce_collection_match && item.collection.as_deref().is_some_and(|c| c != owner);
            if kind != doc.data.kind() || col_mismatch {
                return Err(Error::Conflict(format!(
                    "identity/kind/collection conflict: {}",
                    doc.id
                )));
            }
            item_collections.insert(doc.id.clone(), owner.clone());
        } else {
            if matches!(item.guard, RevisionGuard::Match(Some(_))) {
                return Err(Error::Conflict(format!(
                    "item {} does not exist yet; omit expected_revision when creating",
                    doc.id
                )));
            }
            let col = resolve_collection_for_new_item(tx, item).await?;
            sqlx::query("INSERT INTO content_items(id, package_id, kind) VALUES ($1, $2, $3)")
                .bind(&doc.id)
                .bind(&col)
                .bind(doc.data.kind())
                .execute(&mut **tx)
                .await?;
            known.insert(doc.id.clone(), (doc.data.kind().into(), col.clone(), None));
            item_collections.insert(doc.id.clone(), col);
        }
    }
    Ok((known, item_collections))
}

fn compile_upsert_widgets(items: &[UpsertItem]) -> Result<HashMap<String, CompiledWidget>> {
    let mut compiled = HashMap::new();
    for item in items {
        if let Content::Widget {
            runtime, source, ..
        } = &item.document.data
        {
            compiled.insert(item.document.id.clone(), compile_widget(runtime, source)?);
        }
    }
    Ok(compiled)
}

fn validate_upsert_references(items: &[UpsertItem], known: &KnownItems) -> Result<()> {
    for item in items {
        let doc = &item.document;
        let missing: Vec<String> = doc
            .references()
            .into_iter()
            .map(|l| l.target_id)
            .filter(|id| !known.contains_key(id))
            .collect();
        if !missing.is_empty() {
            return Err(Error::UnknownReferences {
                item_id: doc.id.clone(),
                missing_ids: missing,
            });
        }
        for (id, kinds) in doc.typed_references() {
            if !known
                .get(&id)
                .is_some_and(|(k, _, _)| kinds.contains(&k.as_str()))
            {
                return Err(invalid(format!(
                    "{} has incompatible reference {} (expected one of: {})",
                    doc.id,
                    id,
                    kinds.join(", ")
                )));
            }
        }
    }
    Ok(())
}

async fn write_widget_build(
    tx: &mut Transaction<'_, Postgres>,
    item_id: &str,
    revision: i32,
    compiled: &CompiledWidget,
) -> Result<()> {
    let diagnostics = serde_json::to_value(&compiled.diagnostics)?;
    sqlx::query(
        "INSERT INTO widget_builds \
         (item_id, revision, runtime, build_hash, bundle_js, diagnostics, byte_size) \
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(item_id)
    .bind(revision)
    .bind(&compiled.runtime)
    .bind(&compiled.build_hash)
    .bind(&compiled.bundle_js)
    .bind(diagnostics)
    .bind(compiled.byte_size as i32)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

struct PublishContext<'a> {
    known: &'a KnownItems,
    collections: &'a HashMap<String, String>,
    compiled: &'a HashMap<String, CompiledWidget>,
    provenance: &'a Value,
    guidance: Value,
}

async fn check_existing_revision(
    tx: &mut Transaction<'_, Postgres>,
    item: &UpsertItem,
    rev: i32,
    hash: &str,
    collection: &str,
) -> Result<Option<Value>> {
    let doc = &item.document;
    let old: String = sqlx::query_scalar(
        "SELECT digest FROM content_revisions WHERE item_id = $1 AND revision = $2",
    )
    .bind(&doc.id)
    .bind(rev)
    .fetch_one(&mut **tx)
    .await?;
    if hash == old {
        return Ok(Some(json!({
            "id": doc.id, "kind": doc.data.kind(), "revision": rev,
            "collection": collection, "status": "unchanged"
        })));
    }
    if let RevisionGuard::Match(expected) = item.guard
        && expected != Some(rev)
    {
        return Err(Error::RevisionConflict {
            item_id: doc.id.clone(),
            current_revision: rev,
        });
    }
    Ok(None)
}

async fn write_single_revision(
    tx: &mut Transaction<'_, Postgres>,
    item: &UpsertItem,
    ctx: &PublishContext<'_>,
) -> Result<(Value, bool)> {
    let doc = &item.document;
    let value = serde_json::to_value(doc)?;
    let hash = digest(&value)?;
    let current = ctx.known[&doc.id].2;
    let collection = ctx.collections[&doc.id].as_str();

    if let Some(rev) = current
        && let Some(unchanged) = check_existing_revision(tx, item, rev, &hash, collection).await?
    {
        return Ok((unchanged, false));
    }

    let rev = current.unwrap_or(0) + 1;
    let kind = doc.data.kind();
    let mut provenance = ctx.provenance.clone();
    provenance["guidance"] = json!({
        "north_star": ctx.guidance["north_star"],
        (kind): ctx.guidance[kind]
    });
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

    if let Some(build) = ctx.compiled.get(&doc.id) {
        write_widget_build(tx, &doc.id, rev, build).await?;
    }

    for link in doc.references() {
        sqlx::query(
            // Several coverage locators can share one reverse index entry.
            "INSERT INTO content_links(source_id, source_revision, target_id, relation) \
             VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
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

    let mut entry = json!({
        "id": doc.id,
        "kind": doc.data.kind(),
        "revision": rev,
        "collection": collection,
        "status": if current.is_some() { "updated" } else { "created" }
    });
    if let Some(build) = ctx.compiled.get(&doc.id) {
        entry["build_hash"] = json!(build.build_hash);
        entry["byte_size"] = json!(build.byte_size);
    }
    Ok((entry, true))
}

async fn write_upsert_revisions(
    tx: &mut Transaction<'_, Postgres>,
    items: &[UpsertItem],
    ctx: &PublishContext<'_>,
) -> Result<(Vec<Value>, usize, usize)> {
    let mut saved = Vec::with_capacity(items.len());
    let mut changed = 0;
    let mut unchanged = 0;
    for item in items {
        let (entry, did_change) = write_single_revision(tx, item, ctx).await?;
        if did_change {
            changed += 1;
        } else {
            unchanged += 1;
        }
        saved.push(entry);
    }
    Ok((saved, changed, unchanged))
}

async fn validate_objective_references(tx: &mut Transaction<'_, Postgres>) -> Result<()> {
    let docs = sqlx::query(
        "SELECT document FROM published_content WHERE kind IN ('topic', 'question', 'assessment')",
    )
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
            Content::Question { targets: t, .. } => {
                targets.extend(t.into_iter().map(|t| (t.item_id, t.objective_id)))
            }
            Content::Assessment { draws, .. } => targets.extend(
                draws
                    .into_iter()
                    .filter_map(|d| Some((d.target_id?, d.objective_id))),
            ),
            _ => {}
        }
    }

    for (item_id, objective) in targets {
        if let Some(objective_id) = objective
            && !objective_map
                .get(&item_id)
                .is_some_and(|set| set.contains(&objective_id))
        {
            return Err(invalid(format!(
                "invalid objective {} on {}",
                objective_id, item_id
            )));
        }
    }
    Ok(())
}

pub(crate) async fn lock_publication(tx: &mut Transaction<'_, Postgres>) -> Result<()> {
    sqlx::query("SELECT pg_advisory_xact_lock(6185432)")
        .execute(&mut **tx)
        .await?;
    Ok(())
}

pub(crate) async fn publish_items_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    items: &[UpsertItem],
    provenance: &RevisionProvenance,
    enforce_collection_match: bool,
) -> Result<(Vec<Value>, usize, usize)> {
    validate_upsert_items(items)?;
    let compiled = compile_upsert_widgets(items)?;
    lock_publication(tx).await?;
    let (known, collections) = sync_upsert_items(tx, items, enforce_collection_match).await?;
    validate_upsert_references(items, &known)?;
    let prov_json = serde_json::to_value(provenance)?;
    let ctx = PublishContext {
        known: &known,
        collections: &collections,
        compiled: &compiled,
        provenance: &prov_json,
        guidance: sqlx::query_scalar("SELECT jsonb_object_agg(scope,revision) FROM guidance")
            .fetch_one(&mut **tx)
            .await?,
    };
    let result = write_upsert_revisions(tx, items, &ctx).await?;

    for relation in ["prerequisite", "part_of"] {
        let edges: Vec<(String, String)> = sqlx::query_as(
            "SELECT l.source_id, l.target_id FROM content_links l
             JOIN content_items i ON i.id = l.source_id AND i.current_revision = l.source_revision
             WHERE l.relation = $1",
        )
        .bind(relation)
        .fetch_all(&mut **tx)
        .await?;
        check_acyclic(&edges).map_err(|_| invalid(format!("cycle in {relation} graph")))?;
    }
    validate_objective_references(tx).await?;
    Ok(result)
}

#[derive(Clone)]
pub struct Store {
    pub pool: PgPool,
}

#[derive(Default)]
pub(crate) struct SearchPage<'a> {
    pub query: &'a str,
    pub kind: Option<&'a str>,
    pub tag: Option<&'a str>,
    pub collection: Option<&'a str>,
    pub offset: u32,
    pub difficulty: Option<Difficulty>,
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct QuestionRead {
    question_ids: Option<Vec<String>>,
    collection: Option<String>,
    target_id: Option<String>,
    #[serde(default)]
    offset: u32,
    #[serde(default)]
    include_answers: bool,
    include_choices: Option<bool>,
}

pub struct SaveBranchRequest<'a> {
    pub user: &'a str,
    pub path_id: &'a str,
    pub branch_id: &'a str,
    pub fields: &'a Value,
    pub scope: &'a str,
    pub expected_revision: Option<i32>,
    pub provenance: &'a RevisionProvenance,
}

impl SaveBranchRequest<'_> {
    fn merge(&self, existing: Option<&Branch>) -> Result<Branch> {
        let mut value = match existing {
            Some(branch) => serde_json::to_value(branch)?,
            None => json!({"id": self.branch_id}),
        };
        for field in [
            "title",
            "description",
            "from_topic",
            "rejoin_topic",
            "topics",
        ] {
            if let Some(edit) = self.fields.get(field) {
                value[field] = edit.clone();
            }
        }
        let branch: Branch =
            serde_json::from_value(value).map_err(|e| invalid(format!("invalid branch: {e}")))?;
        if branch.title.is_empty() {
            return Err(invalid("branch title required"));
        }
        Ok(branch)
    }
}

async fn save_personal_branch(
    tx: &mut Transaction<'_, Postgres>,
    req: &SaveBranchRequest<'_>,
    path: &mut Document,
) -> Result<Value> {
    let Content::Path { branches, .. } = &mut path.data else {
        return Err(invalid("target must be a learning path"));
    };
    let personal: Vec<sqlx::types::Json<Branch>> = sqlx::query_scalar(
        "SELECT branch FROM personal_path_branches WHERE learner_id=$1 AND path_id=$2",
    )
    .bind(req.user)
    .bind(req.path_id)
    .fetch_all(&mut **tx)
    .await?;
    let existing = personal.iter().find(|b| b.id == req.branch_id);
    let branch = req.merge(existing.map(|b| &b.0))?;
    branches.extend(
        personal
            .into_iter()
            .map(|b| b.0)
            .filter(|b| b.id != req.branch_id),
    );
    branches.push(branch.clone());
    path.validate().map_err(invalid)?;
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM published_content WHERE kind='topic' AND id=ANY($1)",
    )
    .bind(&branch.topics)
    .fetch_one(&mut **tx)
    .await?;
    if count != branch.topics.len() as i64 {
        return Err(invalid("branch topics must be published topics"));
    }
    sqlx::query(
        "INSERT INTO personal_path_branches(id,learner_id,path_id,branch)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (learner_id,path_id,(branch->>'id')) DO UPDATE SET branch=excluded.branch",
    )
    .bind(Uuid::new_v4())
    .bind(req.user)
    .bind(req.path_id)
    .bind(sqlx::types::Json(&branch))
    .execute(&mut **tx)
    .await?;
    Ok(json!({"saved":true,"scope":"personal","path_id":req.path_id,"branch":branch}))
}

async fn save_canonical_branch(
    tx: &mut Transaction<'_, Postgres>,
    req: &SaveBranchRequest<'_>,
    revision: i32,
    mut path: Document,
) -> Result<Value> {
    if req.expected_revision.is_some_and(|rev| rev != revision) {
        return Err(Error::RevisionConflict {
            item_id: req.path_id.to_owned(),
            current_revision: revision,
        });
    }
    let Content::Path { branches, .. } = &mut path.data else {
        return Err(invalid("target must be a learning path"));
    };
    let slot = branches.iter_mut().find(|b| b.id == req.branch_id);
    let branch = req.merge(slot.as_deref())?;
    if let Some(slot) = slot {
        *slot = branch.clone();
    } else {
        branches.push(branch.clone());
    }
    let item = UpsertItem {
        collection: None,
        guard: RevisionGuard::Match(Some(revision)),
        document: path,
    };
    let (saved, changed, unchanged) =
        publish_items_in_tx(tx, &[item], req.provenance, false).await?;
    Ok(json!({
        "saved": true,"scope":"canonical","path_id":req.path_id,"branch":branch,
        "result":{"saved":saved,"changed":changed,"unchanged":unchanged}
    }))
}

impl Store {
    pub async fn get_widget_build(&self, id: &str, revision: Option<i32>) -> Result<Value> {
        let row = match revision {
            Some(rev) => {
                sqlx::query(
                    "SELECT r.revision, r.document, b.runtime, b.build_hash, b.bundle_js, b.byte_size \
                     FROM content_items i \
                     JOIN content_revisions r ON r.item_id = i.id AND r.revision = $2 \
                     JOIN widget_builds b ON b.item_id = r.item_id AND b.revision = r.revision \
                     WHERE i.id = $1 AND i.kind = 'widget' AND i.current_revision IS NOT NULL",
                )
                .bind(id)
                .bind(rev)
                .fetch_optional(&self.pool)
                .await?
            }
            None => {
                sqlx::query(
                    "SELECT r.revision, r.document, b.runtime, b.build_hash, b.bundle_js, b.byte_size \
                     FROM content_items i \
                     JOIN content_revisions r ON r.item_id = i.id AND r.revision = i.current_revision \
                     JOIN widget_builds b ON b.item_id = r.item_id AND b.revision = r.revision \
                     WHERE i.id = $1 AND i.kind = 'widget' AND i.current_revision IS NOT NULL",
                )
                .bind(id)
                .fetch_optional(&self.pool)
                .await?
            }
        }
        .ok_or_else(|| Error::Missing(format!("widget {id}")))?;
        let rev: i32 = row.try_get("revision")?;
        let doc: Document = serde_json::from_value(row.try_get("document")?)?;
        let Content::Widget {
            props_schema,
            default_props,
            fallback,
            ..
        } = doc.data
        else {
            return Err(Error::Missing(format!("widget {id}")));
        };
        Ok(json!({
            "id": doc.id,
            "revision": rev,
            "title": doc.title,
            "summary": doc.summary,
            "runtime": row.get::<String, _>("runtime"),
            "build_hash": row.get::<String, _>("build_hash"),
            "bundle_js": row.get::<String, _>("bundle_js"),
            "byte_size": row.get::<i32, _>("byte_size"),
            "props_schema": props_schema,
            "default_props": default_props,
            "fallback": fallback
        }))
    }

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

    /// One published item as a reader sees it. An author also gets its planning fields.
    pub async fn get(&self, id: &str, author: bool) -> Result<Value> {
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

        let backlinks: Vec<Value> = sqlx::query_scalar(
            "SELECT jsonb_build_object('id',p.id,'relation',l.relation,'title',p.document->>'title','kind',p.kind)
               || coalesce(coverage - 'target_id','{}'::jsonb)
             FROM content_links l
             JOIN published_content p ON p.id=l.source_id AND p.revision=l.source_revision
             LEFT JOIN LATERAL jsonb_array_elements(p.document->'links') coverage
               ON l.relation='covers' AND coverage->>'target_id'=l.target_id AND coverage->>'relation'='covers'
             WHERE l.target_id=$1 AND p.kind <> 'question'
             ORDER BY p.document->>'title'",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await?;
        let outgoing: Vec<_> = doc.visible_references().collect();
        Ok(json!({
            "revision": revision,
            "package_id": package_id,
            "collection": package_id,
            "provenance": provenance,
            "document": doc.for_reader(author),
            "backlinks": backlinks,
            "links": outgoing
        }))
    }

    // A read-only author operation. Project only the requested fields, without
    // learner context, publication notes or an assessment attempt.
    pub(crate) async fn read_questions(&self, request: QuestionRead) -> Result<Value> {
        let QuestionRead {
            question_ids,
            collection,
            target_id,
            offset,
            include_answers,
            include_choices,
        } = request;
        let valid_selection = match (&question_ids, &collection) {
            (Some(ids), None) => {
                (1..=100).contains(&ids.len()) && target_id.is_none() && offset == 0
            }
            (None, Some(id)) => valid_id(id),
            _ => false,
        };
        if !valid_selection {
            return Err(invalid(
                "send 1 to 100 question_ids or a collection with optional target_id and offset",
            ));
        }
        let questions: Vec<Value> = sqlx::query_scalar(
            "SELECT jsonb_build_object('id', id, 'revision', revision, 'prompt', document->'body',
                       'question_kind', document#>'{data,question_kind}')
                || CASE WHEN $5 THEN jsonb_build_object('choices', document#>'{data,choices}') ELSE '{}'::jsonb END
                || CASE WHEN $6 THEN jsonb_build_object('answer', document#>'{data,answer}',
                       'explanation', document#>'{data,explanation}', 'targets', document#>'{data,targets}')
                   ELSE '{}'::jsonb END
             FROM published_content WHERE kind='question'
               AND (id=ANY($1::text[]) OR package_id=$2)
               AND ($3::text IS NULL OR document#>'{data,targets}' @>
                    jsonb_build_array(jsonb_build_object('item_id',$3::text)))
             ORDER BY array_position($1,id), id LIMIT 100 OFFSET $4"
        )
        .bind(&question_ids)
        .bind(collection)
        .bind(target_id)
        .bind(i64::from(offset))
        .bind(include_choices.unwrap_or(true))
        .bind(include_answers)
        .fetch_all(&self.pool)
        .await?;
        if question_ids.is_some_and(|ids| ids.len() != questions.len()) {
            return Err(invalid(
                "question_ids must name distinct published questions",
            ));
        }
        Ok(Value::Array(questions))
    }

    pub async fn search(&self, q: &str, kind: Option<&str>, tag: Option<&str>) -> Result<Value> {
        if kind == Some("question") {
            return Ok(json!([]));
        }
        self.search_page(SearchPage {
            query: q,
            kind,
            tag,
            ..Default::default()
        })
        .await
    }

    // Application checks author access for explicit question searches.
    pub(crate) async fn search_page(&self, page: SearchPage<'_>) -> Result<Value> {
        let SearchPage {
            query: q,
            kind,
            tag,
            collection,
            offset,
            difficulty,
        } = page;
        let rows = sqlx::query(
            "SELECT id, package_id, kind, revision, \
                    document->>'title' AS title, \
                    document#>>'{data,difficulty}' AS difficulty, \
                    document#>>'{data,question_kind}' AS question_kind, \
                    document#>'{data,targets}' AS targets, \
                    document->>'summary' AS summary, \
                    coalesce(document->'tags', '[]'::jsonb) AS tags \
             FROM published_content \
             WHERE (kind <> 'question' OR $2::text = 'question') \
               AND ($6::jsonb IS NULL OR document#>'{data,difficulty}' = $6) \
               AND ($4::text IS NULL OR package_id = $4) \
               AND ($2::text IS NULL OR kind = $2) \
               AND ($3::text IS NULL OR (document->'tags') ? $3) \
               AND ($1 = '' OR search_vector @@ websearch_to_tsquery('english', $1) \
                    OR strpos(lower(document->>'title'), lower($1)) > 0 \
                    OR strpos(lower(id), lower($1)) > 0) \
             ORDER BY CASE WHEN $1 = '' THEN 0 ELSE ts_rank(search_vector, websearch_to_tsquery('english', $1)) END DESC, title, id \
             LIMIT 200 OFFSET $5",
        )
        .bind(q)
        .bind(kind)
        .bind(tag)
        .bind(collection)
        .bind(i64::from(offset))
        .bind(difficulty.map(sqlx::types::Json))
        .fetch_all(&self.pool)
        .await?;
        let items: Vec<_> = rows
            .iter()
            .map(|r| {
                if kind == Some("question") {
                    return json!({
                        "id":r.get::<String,_>("id"),
                        "kind":"question",
                        "tags":r.get::<Value,_>("tags"),
                        "difficulty":r.get::<Option<String>,_>("difficulty"),
                        "question_kind":r.get::<String,_>("question_kind"),
                        "targets":r.get::<Value,_>("targets"),
                        "title":r.get::<String,_>("title"),
                        "collection":r.get::<String,_>("package_id"),
                        "revision":r.get::<i32,_>("revision"),
                    });
                }
                json!({
                    "id": r.get::<String, _>("id"),
                    "package_id": r.get::<String, _>("package_id"),
                    "collection": r.get::<String, _>("package_id"),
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

    /// Fetch all bases in one query under the same lock as publication.
    /// Disjoint edits cannot overwrite each other with a stale snapshot.
    pub(crate) async fn edit_documents(
        &self,
        ids: &[&str],
        provenance: &RevisionProvenance,
        build: impl FnOnce(&mut HashMap<String, Value>) -> Result<Vec<UpsertItem>>,
    ) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        lock_publication(&mut tx).await?;
        let rows: Vec<(String, Value)> =
            sqlx::query_as("SELECT id, document FROM published_content WHERE id = ANY($1)")
                .bind(ids)
                .fetch_all(&mut *tx)
                .await?;
        let items = build(&mut rows.into_iter().collect())?;
        let (saved, changed, unchanged) =
            publish_items_in_tx(&mut tx, &items, provenance, false).await?;
        tx.commit().await?;
        Ok(json!({"saved":saved,"changed":changed,"unchanged":unchanged}))
    }

    pub async fn save_branch(&self, req: SaveBranchRequest<'_>) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        lock_publication(&mut tx).await?;
        let (revision, sqlx::types::Json(mut path)): (i32, sqlx::types::Json<Document>) =
            sqlx::query_as("SELECT revision, document FROM published_content WHERE id=$1")
                .bind(req.path_id)
                .fetch_optional(&mut *tx)
                .await?
                .ok_or_else(|| Error::Missing(req.path_id.to_owned()))?;
        let result = match req.scope {
            "personal" => save_personal_branch(&mut tx, &req, &mut path).await?,
            "canonical" => save_canonical_branch(&mut tx, &req, revision, path).await?,
            _ => return Err(invalid("scope must be 'personal' or 'canonical'")),
        };
        tx.commit().await?;
        Ok(result)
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
        if pkg.schema_version != 1 || !valid_id(&pkg.id) || pkg.title.trim().is_empty() {
            return Err(invalid("invalid package manifest"));
        }
        let items: Vec<UpsertItem> = pkg
            .entries
            .into_iter()
            .map(|e| UpsertItem {
                collection: Some(pkg.id.clone()),
                guard: RevisionGuard::Match(e.expected_revision),
                document: e.document,
            })
            .collect();
        let mut tx = self.pool.begin().await?;
        ensure_collection_row(&mut tx, &pkg.id, &pkg.title, &pkg.version, true).await?;
        let (_, changed, unchanged) =
            publish_items_in_tx(&mut tx, &items, provenance, true).await?;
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
        let rows: Vec<(String, String, String, i64)> = sqlx::query_as(
            "SELECT p.id, p.title, p.version, count(i.id) AS item_count \
             FROM content_packages p \
             LEFT JOIN content_items i ON i.package_id = p.id AND i.current_revision IS NOT NULL \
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

    pub async fn is_author(&self, subject: &str) -> Result<bool> {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM author_roles WHERE subject = $1)")
                .bind(subject)
                .fetch_one(&self.pool)
                .await?;
        Ok(exists)
    }

    pub async fn grant_author(&self, subject: &str, granted_by: Option<&str>) -> Result<()> {
        let trimmed = subject.trim();
        if trimmed.is_empty() {
            return Err(invalid("author subject required"));
        }
        sqlx::query(
            "INSERT INTO author_roles (subject, granted_by) VALUES ($1, $2) \
             ON CONFLICT (subject) DO NOTHING",
        )
        .bind(trimmed)
        .bind(granted_by)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn revoke_author(&self, subject: &str) -> Result<bool> {
        let deleted = sqlx::query("DELETE FROM author_roles WHERE subject = $1")
            .bind(subject.trim())
            .execute(&self.pool)
            .await?
            .rows_affected();
        Ok(deleted > 0)
    }
}
