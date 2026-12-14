//! Revisioned authoring guidance is separate from both library items and learner state.
use crate::{
    content::{Store, lock_publication},
    domain::{GUIDANCE_SCOPES, fence_marker},
    error::{Error, Result},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, Postgres, Transaction};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct GuidanceEdit {
    scope: String,
    body: Option<String>,
    exemplars: Option<Vec<String>>,
    expected_revision: Option<i32>,
}

#[derive(Serialize, FromRow)]
struct Guidance {
    scope: String,
    revision: i32,
    body: String,
    exemplars: Vec<String>,
    actor: Option<String>,
    created_at: Option<chrono::DateTime<chrono::Utc>>,
}

fn check_scope(scope: &str) -> Result<()> {
    if GUIDANCE_SCOPES.contains(&scope) {
        Ok(())
    } else {
        Err(Error::Invalid(format!(
            "unknown guidance scope '{scope}', see orient().guidance_scopes"
        )))
    }
}

fn check_sections(body: &str) -> Result<()> {
    let mut fence = None;
    let mut headings = Vec::new();
    for line in body.lines() {
        if let Some((ch, n)) = fence {
            if line.trim().len() >= n && line.trim().chars().all(|c| c == ch) {
                fence = None;
            }
        } else if let Some((ch, n, _)) = fence_marker(line) {
            fence = Some((ch, n));
        } else if let Some(title) = line.trim().strip_prefix("## ") {
            headings.push(title.trim());
        }
    }
    if headings != ["Purpose", "Shape", "Done when", "Anti-patterns"] {
        return Err(Error::Invalid("use these four Markdown headings in order: ## Purpose, ## Shape, ## Done when, ## Anti-patterns".into()));
    }
    Ok(())
}

async fn validate_exemplars(tx: &mut Transaction<'_, Postgres>, ids: &[String]) -> Result<()> {
    let missing: Vec<String> = sqlx::query_scalar(
        "SELECT id FROM unnest($1::text[]) ids(id) EXCEPT SELECT id FROM published_content",
    )
    .bind(ids)
    .fetch_all(&mut **tx)
    .await?;
    if !missing.is_empty() {
        return Err(Error::Invalid(format!(
            "exemplars must name published items, missing {}",
            missing.join(", ")
        )));
    }
    Ok(())
}

impl Store {
    pub(crate) async fn guidance(
        &self,
        scope: &str,
        revision: Option<i32>,
        author: bool,
    ) -> Result<Value> {
        check_scope(scope)?;
        let record: Guidance = sqlx::query_as(
            "SELECT scope::text, revision, body, exemplars, actor, created_at FROM guidance_history
             WHERE scope::text=$1 AND ($2::int IS NULL OR revision=$2)
             ORDER BY revision DESC LIMIT 1",
        )
        .bind(scope)
        .bind(revision)
        .fetch_optional(&self.pool)
        .await?
        .ok_or_else(|| Error::Missing(format!("no such revision for guidance {scope}")))?;
        let mut result = serde_json::to_value(record)?;
        if !author && let Some(fields) = result.as_object_mut() {
            fields.remove("actor");
        }
        Ok(result)
    }

    pub(crate) async fn save_guidance(&self, actor: &str, edit: GuidanceEdit) -> Result<Value> {
        check_scope(&edit.scope)?;
        if edit.body.is_none() && edit.exemplars.is_none() {
            return Err(Error::Invalid(
                "supply body or exemplars for save_guidance".into(),
            ));
        }
        let mut tx = self.pool.begin().await?;
        lock_publication(&mut tx).await?;
        let current: Guidance = sqlx::query_as(
            "SELECT scope::text, revision, body, exemplars, actor, created_at FROM guidance WHERE scope::text=$1",
        ).bind(&edit.scope).fetch_one(&mut *tx).await?;
        if edit
            .expected_revision
            .is_some_and(|r| r != current.revision)
        {
            return Err(Error::GuidanceConflict {
                scope: edit.scope,
                current_revision: current.revision,
            });
        }
        if let Some(body) = &edit.body
            && edit.scope != "north_star"
        {
            check_sections(body)?;
        }
        let body = edit.body.as_ref().unwrap_or(&current.body);
        let exemplars = edit.exemplars.as_ref().unwrap_or(&current.exemplars);
        if body == &current.body && exemplars == &current.exemplars {
            return Ok(serde_json::to_value(current)?);
        }
        validate_exemplars(&mut tx, exemplars).await?;
        let saved: Guidance = sqlx::query_as(
            "INSERT INTO guidance_revisions(scope,revision,body,exemplars,actor)
             VALUES ($1::text::guidance_scope,$2,$3,$4,$5)
             RETURNING scope::text,revision,body,exemplars,actor,created_at",
        )
        .bind(edit.scope)
        .bind(current.revision + 1)
        .bind(body)
        .bind(exemplars)
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(serde_json::to_value(saved)?)
    }

    pub(crate) async fn guidance_backlinks(&self, id: &str) -> Result<Vec<Value>> {
        Ok(sqlx::query_scalar(
            "SELECT jsonb_build_object('scope',scope,'revision',revision)
             FROM guidance WHERE $1=ANY(exemplars) ORDER BY scope",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await?)
    }

    pub(crate) async fn outdated_items(&self, scope: &str, offset: u32) -> Result<Value> {
        check_scope(scope)?;
        let items: Vec<Value> = sqlx::query_scalar(
            "SELECT jsonb_build_object('id',p.id,'kind',p.kind,'title',p.document->>'title',
                    'revision',p.revision,'collection',p.package_id,'current_revision',g.revision,
                    'saved_revision',p.provenance->'guidance'->($1::text))
             FROM published_content p JOIN guidance g ON g.scope::text=$1
             WHERE ($1='north_star' OR p.kind=$1)
               AND (p.provenance->'guidance'->>($1::text))::int < g.revision
             ORDER BY p.id LIMIT 200 OFFSET $2",
        )
        .bind(scope)
        .bind(i64::from(offset))
        .fetch_all(&self.pool)
        .await?;
        Ok(json!(items))
    }
}
