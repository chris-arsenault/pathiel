//! Withdraw questions and assessments without removing revision-pinned history.
use crate::{
    content::{Store, lock_publication},
    domain::{RevisionProvenance, valid_id},
    error::{Error, Result},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{Postgres, Transaction};
use std::collections::{HashMap, HashSet};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DeleteItem {
    pub id: String,
    pub kind: String,
    pub expected_revision: i32,
}

fn validate_items(items: &[DeleteItem]) -> Result<Vec<&str>> {
    if items.is_empty() {
        return Err(Error::Invalid("at least one deletion is required".into()));
    }
    let mut seen = HashSet::new();
    for item in items {
        if !matches!(item.kind.as_str(), "question" | "assessment")
            || !valid_id(&item.id)
            || item.expected_revision < 1
        {
            return Err(Error::Invalid(
                "each deletion requires a question or assessment, a valid ID and a positive expected_revision".into(),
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
        if *revision != item.expected_revision {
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
         ORDER BY l.target_id, l.source_id LIMIT 25",
    )
    .bind(ids)
    .fetch_all(&mut **tx)
    .await?;
    if !blockers.is_empty() {
        return Err(Error::ContentInUse(blockers));
    }
    Ok(())
}

impl Store {
    pub(crate) async fn delete_items(
        &self,
        items: Vec<DeleteItem>,
        provenance: &RevisionProvenance,
    ) -> Result<Value> {
        let ids = validate_items(&items)?;
        let mut tx = self.pool.begin().await?;
        lock_publication(&mut tx).await?;
        check_revisions(&mut tx, &items, &ids).await?;
        check_references(&mut tx, &ids).await?;
        sqlx::query(
            "INSERT INTO content_deletions(item_id, revision, provenance)
             SELECT id, current_revision, $2 FROM content_items WHERE id = ANY($1)",
        )
        .bind(&ids)
        .bind(serde_json::to_value(provenance)?)
        .execute(&mut *tx)
        .await?;
        sqlx::query("UPDATE content_items SET current_revision = NULL WHERE id = ANY($1)")
            .bind(&ids)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(json!({"deleted": ids, "changed": ids.len()}))
    }
}
