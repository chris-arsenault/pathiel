//! Withdraw library items without removing revision-pinned history.
use crate::{
    content::{Store, lock_publication, publish_items_in_tx},
    domain::{Content, Document, RevisionGuard, RevisionProvenance, UpsertItem, valid_id},
    error::{Error, Result},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{Postgres, Transaction};
use std::collections::{HashMap, HashSet};

pub(crate) const AUTHOR_KINDS: &[&str] = &["question", "assessment", "widget"];
pub(crate) const ADMIN_KINDS: &[&str] = &["path", "topic", "lesson"];

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DeleteItem {
    pub id: String,
    pub kind: String,
    pub expected_revision: Option<i32>,
}

fn validate_items(items: &[DeleteItem]) -> Result<Vec<&str>> {
    if items.is_empty() {
        return Err(Error::Invalid("at least one deletion is required".into()));
    }
    let mut seen = HashSet::new();
    for item in items {
        if (!AUTHOR_KINDS.contains(&item.kind.as_str())
            && !ADMIN_KINDS.contains(&item.kind.as_str()))
            || !valid_id(&item.id)
            || item.expected_revision.is_some_and(|rev| rev < 1)
        {
            return Err(Error::Invalid(
                "each deletion requires a supported kind, a valid ID and, if supplied, a positive expected_revision".into(),
            ));
        }
        if !seen.insert(&item.id) {
            return Err(Error::Invalid(format!("duplicate content ID: {}", item.id)));
        }
    }
    Ok(items.iter().map(|i| i.id.as_str()).collect())
}

async fn check_revisions(
    tx: &mut Transaction<'_, Postgres>,
    items: &[DeleteItem],
    ids: &[&str],
) -> Result<()> {
    let rows: Vec<(String, String, i32)> = sqlx::query_as(
        "SELECT id, kind, current_revision FROM content_items
         WHERE id = ANY($1) AND current_revision IS NOT NULL FOR UPDATE",
    )
    .bind(ids)
    .fetch_all(&mut **tx)
    .await?;
    let current: HashMap<_, _> = rows.into_iter().map(|(id, k, r)| (id, (k, r))).collect();
    for item in items {
        let (kind, revision) = current
            .get(&item.id)
            .ok_or_else(|| Error::Missing(item.id.clone()))?;
        if kind != &item.kind {
            return Err(Error::Invalid(format!(
                "{} is not a {}",
                item.id, item.kind
            )));
        }
        if item
            .expected_revision
            .is_some_and(|expected| expected != *revision)
        {
            return Err(Error::RevisionConflict {
                item_id: item.id.clone(),
                current_revision: *revision,
            });
        }
    }
    Ok(())
}

async fn check_references(tx: &mut Transaction<'_, Postgres>, ids: &[&str]) -> Result<()> {
    // Old links remain available to pinned attempts. Only current sources outside
    // the transaction can be stranded by this deletion.
    let blockers: Vec<(String, String)> = sqlx::query_as(
        "SELECT DISTINCT l.target_id, l.source_id FROM content_links l
         JOIN content_items i ON i.id = l.source_id AND i.current_revision = l.source_revision
         WHERE l.target_id = ANY($1) AND NOT (l.source_id = ANY($1))
         UNION
         SELECT target_id, 'guidance:' || scope::text FROM guidance, unnest(exemplars) AS e(target_id)
         WHERE target_id = ANY($1)
         ORDER BY 1, 2 LIMIT 25",
    )
    .bind(ids)
    .fetch_all(&mut **tx)
    .await?;
    if !blockers.is_empty() {
        return Err(Error::ContentInUse(blockers));
    }
    Ok(())
}

async fn withdraw(
    tx: &mut Transaction<'_, Postgres>,
    ids: &[&str],
    provenance: &RevisionProvenance,
) -> Result<()> {
    check_references(tx, ids).await?;
    sqlx::query(
        "INSERT INTO content_deletions(item_id, revision, provenance)
             SELECT id, current_revision, $2 FROM content_items WHERE id = ANY($1)",
    )
    .bind(ids)
    .bind(serde_json::to_value(provenance)?)
    .execute(&mut **tx)
    .await?;
    sqlx::query("UPDATE content_items SET current_revision = NULL WHERE id = ANY($1)")
        .bind(ids)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

// Only the structured assessment lists on paths, topics, sections and lessons in this collection
// belong to the bank. Prose, explicit links and other collections remain blockers.
async fn unlink_assessments(
    tx: &mut Transaction<'_, Postgres>,
    collection: &str,
    quizzes: &HashSet<&str>,
    provenance: &RevisionProvenance,
) -> Result<(usize, usize, usize)> {
    if quizzes.is_empty() {
        return Ok((0, 0, 0));
    }
    let containers: Vec<(i32, sqlx::types::Json<Document>)> = sqlx::query_as(
        "SELECT revision, document FROM published_content \
         WHERE package_id=$1 AND kind IN ('topic', 'lesson', 'path')",
    )
    .bind(collection)
    .fetch_all(&mut **tx)
    .await?;
    let mut edits = Vec::new();
    let mut topics_updated = 0;
    let mut lessons_updated = 0;
    let mut paths_updated = 0;
    for (revision, sqlx::types::Json(mut document)) in containers {
        let remove = |ids: &mut Vec<String>| {
            let count = ids.len();
            ids.retain(|id| !quizzes.contains(id.as_str()));
            count != ids.len()
        };
        let (changed, counter) = match &mut document.data {
            Content::Topic {
                assessments,
                sections,
                ..
            } => {
                let mut changed = remove(assessments);
                for section in sections {
                    changed |= remove(&mut section.assessments);
                }
                (changed, &mut topics_updated)
            }
            Content::Lesson { assessments, .. } => (remove(assessments), &mut lessons_updated),
            Content::Path { assessments, .. } => (remove(assessments), &mut paths_updated),
            _ => continue,
        };
        if changed {
            *counter += 1;
            edits.push(UpsertItem {
                document,
                collection: Some(collection.to_owned()),
                guard: RevisionGuard::Match(Some(revision)),
            });
        }
    }
    if !edits.is_empty() {
        publish_items_in_tx(tx, &edits, provenance, true).await?;
    }
    Ok((topics_updated, lessons_updated, paths_updated))
}

impl Store {
    pub(crate) async fn delete_question_bank(
        &self,
        collection: &str,
        provenance: &RevisionProvenance,
    ) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        lock_publication(&mut tx).await?;
        let rows: Vec<(String, String)> = sqlx::query_as(
            "SELECT id,kind FROM content_items WHERE package_id=$1
             AND current_revision IS NOT NULL AND kind IN ('assessment','question') FOR UPDATE",
        )
        .bind(collection)
        .fetch_all(&mut *tx)
        .await?;
        if rows.is_empty()
            && !sqlx::query_scalar::<_, bool>(
                "SELECT EXISTS(SELECT 1 FROM content_packages WHERE id=$1)",
            )
            .bind(collection)
            .fetch_one(&mut *tx)
            .await?
        {
            return Err(Error::Missing(format!("unknown collection {collection}")));
        }
        let ids: Vec<_> = rows.iter().map(|(id, _)| id.as_str()).collect();
        let quizzes = rows
            .iter()
            .filter(|(_, k)| k == "assessment")
            .map(|(id, _)| id.as_str())
            .collect::<HashSet<_>>();
        let (topics_updated, lessons_updated, paths_updated) =
            unlink_assessments(&mut tx, collection, &quizzes, provenance).await?;
        withdraw(&mut tx, &ids, provenance).await?;
        tx.commit().await?;
        let mut reply = json!({
            "collection": collection,
            "changed": ids.len(),
            "questions": ids.len() - quizzes.len(),
            "assessments": quizzes.len(),
            "topics_updated": topics_updated
        });
        if paths_updated > 0 {
            reply["paths_updated"] = json!(paths_updated);
        }
        if lessons_updated > 0 {
            reply["lessons_updated"] = json!(lessons_updated);
        }
        Ok(reply)
    }

    pub(crate) async fn delete_items(
        &self,
        items: Vec<DeleteItem>,
        provenance: &RevisionProvenance,
    ) -> Result<Value> {
        let ids = validate_items(&items)?;
        let mut tx = self.pool.begin().await?;
        lock_publication(&mut tx).await?;
        check_revisions(&mut tx, &items, &ids).await?;
        withdraw(&mut tx, &ids, provenance).await?;
        tx.commit().await?;
        Ok(json!({"deleted": ids, "changed": ids.len()}))
    }
}
