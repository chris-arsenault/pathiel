use crate::{
    content::Store,
    domain::*,
    error::{Error, Result},
};
use serde_json::{Value, json};
use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

async fn insert_artifacts(
    store: &Store,
    tx: &mut Transaction<'_, Postgres>,
    user: &str,
    session_id: Uuid,
    source: &Value,
    items: Vec<ArtifactInput>,
) -> Result<Vec<Uuid>> {
    let mut ids = Vec::new();
    for artifact in items {
        if !matches!(
            artifact.kind.as_str(),
            "note" | "gotcha" | "question" | "recommendation" | "path_proposal" | "content_draft"
        ) || artifact.title.trim().is_empty()
        {
            return Err(Error::Invalid("invalid learning artifact".into()));
        }
        if let Some(target_id) = &artifact.target_id {
            store.get_doc(target_id).await?;
        }
        let id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO learning_artifacts \
             (id, learner_id, session_id, target_id, kind, title, body, payload, source) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        )
        .bind(id)
        .bind(user)
        .bind(session_id)
        .bind(artifact.target_id)
        .bind(artifact.kind)
        .bind(artifact.title)
        .bind(artifact.body)
        .bind(artifact.payload)
        .bind(source)
        .execute(&mut **tx)
        .await?;
        ids.push(id);
    }
    Ok(ids)
}

async fn insert_evidence(
    store: &Store,
    tx: &mut Transaction<'_, Postgres>,
    user: &str,
    session_id: Uuid,
    source: &Value,
    items: Vec<EvidenceInput>,
) -> Result<Vec<Uuid>> {
    let mut ids = Vec::new();
    for item in items {
        let (_, doc) = store.get_doc(&item.target_id).await?;
        if !matches!(
            doc.data,
            Content::Topic { .. } | Content::Concept | Content::Term { .. }
        ) || !matches!(
            item.outcome.as_str(),
            "familiar" | "success" | "difficulty" | "correction"
        ) || item.detail.trim().is_empty()
        {
            return Err(Error::Invalid("invalid evidence".into()));
        }
        if let Some(objective_id) = &item.objective_id
            && !matches!(
                &doc.data,
                Content::Topic { objectives, .. } if objectives.iter().any(|x| &x.id == objective_id)
            )
        {
            return Err(Error::Invalid("unknown learning objective".into()));
        }
        let id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO learning_evidence \
             (id, learner_id, target_id, objective_id, session_id, outcome, dimension, detail, source) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        )
        .bind(id)
        .bind(user)
        .bind(item.target_id)
        .bind(item.objective_id)
        .bind(session_id)
        .bind(item.outcome)
        .bind(item.dimension.as_str())
        .bind(item.detail)
        .bind(source)
        .execute(&mut **tx)
        .await?;
        ids.push(id);
    }
    Ok(ids)
}

impl Store {
    pub async fn activity(
        &self,
        user: &str,
        id: &str,
        event: &str,
        path: Option<&str>,
    ) -> Result<Value> {
        if !matches!(event, "opened" | "completed" | "skipped" | "bookmarked") {
            return Err(Error::Invalid("unknown activity event".into()));
        }
        let (rev, _) = self.get_doc(id).await?;
        if let Some(path_id) = path
            && !matches!(self.get_doc(path_id).await?.1.data, Content::Path { .. })
        {
            return Err(Error::Invalid("not a path".into()));
        }
        sqlx::query(
            "INSERT INTO learning_activity(id, learner_id, item_id, revision, event, path_id) \
             VALUES ($1, $2, $3, $4, $5, $6)",
        )
        .bind(Uuid::new_v4())
        .bind(user)
        .bind(id)
        .bind(rev)
        .bind(event)
        .bind(path)
        .execute(&self.pool)
        .await?;
        Ok(json!({ "recorded": true }))
    }

    pub async fn session(&self, user: &str, input: SessionInput) -> Result<Value> {
        if input.title.trim().is_empty() {
            return Err(Error::Invalid("session title required".into()));
        }
        let source = serde_json::to_value(&input.source)?;
        let session_id = Uuid::new_v4();
        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "INSERT INTO learning_sessions(id, learner_id, title, summary, source) \
             VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(session_id)
        .bind(user)
        .bind(input.title)
        .bind(input.summary)
        .bind(&source)
        .execute(&mut *tx)
        .await?;

        let artifacts =
            insert_artifacts(self, &mut tx, user, session_id, &source, input.artifacts).await?;
        let evidence =
            insert_evidence(self, &mut tx, user, session_id, &source, input.evidence).await?;

        tx.commit().await?;
        Ok(json!({
            "session_id": session_id,
            "artifacts": artifacts,
            "evidence": evidence
        }))
    }

    pub async fn artifacts(&self, user: &str, target: Option<&str>) -> Result<Value> {
        let rows: Vec<Value> = sqlx::query_scalar(
            "SELECT to_jsonb(a) - 'learner_id' \
             FROM learning_artifacts a \
             WHERE learner_id = $1 AND ($2::text IS NULL OR target_id = $2) \
             ORDER BY updated_at DESC \
             LIMIT 200",
        )
        .bind(user)
        .bind(target)
        .fetch_all(&self.pool)
        .await?;
        Ok(json!(rows))
    }

    pub async fn edit_artifact(
        &self,
        user: &str,
        id: Uuid,
        title: Option<&str>,
        body: Option<&str>,
        status: Option<&str>,
    ) -> Result<Value> {
        if status.is_some_and(|s| !matches!(s, "open" | "resolved" | "dismissed")) {
            return Err(Error::Invalid(
                "invalid status; acceptance uses the specific application operation".into(),
            ));
        }
        let row: Option<Value> = sqlx::query_scalar(
            "UPDATE learning_artifacts a \
             SET title = coalesce($3, title), body = coalesce($4, body), \
                 status = coalesce($5, status), updated_at = now() \
             WHERE id = $1 AND learner_id = $2 AND status <> 'accepted' \
             RETURNING to_jsonb(a) - 'learner_id'",
        )
        .bind(id)
        .bind(user)
        .bind(title)
        .bind(body)
        .bind(status)
        .fetch_optional(&self.pool)
        .await?;
        row.ok_or_else(|| Error::Missing("editable artifact not found".into()))
    }

    pub async fn profile(&self, user: &str, target: Option<&str>) -> Result<Value> {
        let evidence: Vec<Value> = sqlx::query_scalar(
            "SELECT to_jsonb(e) - 'learner_id' \
             FROM learning_evidence e \
             WHERE learner_id = $1 AND ($2::text IS NULL OR target_id = $2) \
               AND NOT EXISTS (SELECT 1 FROM learning_evidence n WHERE n.learner_id = e.learner_id AND n.supersedes_id = e.id) \
             ORDER BY created_at DESC \
             LIMIT 500",
        )
        .bind(user)
        .bind(target)
        .fetch_all(&self.pool)
        .await?;
        let activity: Vec<Value> = sqlx::query_scalar(
            "SELECT to_jsonb(a) - 'learner_id' \
             FROM learning_activity a \
             WHERE learner_id = $1 AND ($2::text IS NULL OR item_id = $2) \
             ORDER BY occurred_at DESC \
             LIMIT 100",
        )
        .bind(user)
        .bind(target)
        .fetch_all(&self.pool)
        .await?;
        // Deliberately conservative: only evaluation-backed application/derivation/etc. demonstrates understanding.
        let summaries: Vec<Value> = sqlx::query_scalar(
            r#"WITH recent AS (
                SELECT DISTINCT ON (target_id, coalesce(objective_id, ''), dimension) *
                FROM learning_evidence e
                WHERE learner_id = $1 AND ($2::text IS NULL OR target_id = $2)
                  AND NOT EXISTS (SELECT 1 FROM learning_evidence n WHERE n.learner_id = e.learner_id AND n.supersedes_id = e.id)
                ORDER BY target_id, coalesce(objective_id, ''), dimension, created_at DESC
            )
            SELECT jsonb_build_object(
                'target_id', r.target_id,
                'objective_id', r.objective_id,
                'title', p.document->>'title',
                'dimension', r.dimension,
                'state', CASE
                    WHEN r.outcome = 'difficulty' THEN 'developing'
                    WHEN r.outcome = 'success' AND r.evaluation_id IS NOT NULL AND r.dimension NOT IN ('recognition', 'recall') AND r.created_at < now() - interval '30 days' THEN 'review_needed'
                    WHEN r.outcome = 'success' AND r.evaluation_id IS NOT NULL AND r.dimension NOT IN ('recognition', 'recall') THEN 'demonstrated'
                    WHEN r.outcome = 'success' THEN 'developing'
                    ELSE 'familiar'
                END,
                'detail', r.detail,
                'last_evidence', r.created_at
            )
            FROM recent r
            JOIN published_content p ON p.id = r.target_id
            ORDER BY r.created_at DESC"#,
        )
        .bind(user)
        .bind(target)
        .fetch_all(&self.pool)
        .await?;
        Ok(json!({
            "evidence": evidence,
            "activity": activity,
            "understanding": summaries
        }))
    }

    pub async fn learning_context(&self, user: &str, id: &str) -> Result<Value> {
        let content = self.get(id).await?;
        let profile = self.profile(user, Some(id)).await?;
        let annotations = self.artifacts(user, Some(id)).await?;
        let (_, doc) = self.get_doc(id).await?;
        let mut related = Vec::new();
        for link in doc.references().into_iter().take(50) {
            let (revision, target_doc) = self.get_doc(&link.target_id).await?;
            if !matches!(target_doc.data, Content::Question { .. }) {
                related.push(json!({
                    "id": target_doc.id,
                    "title": target_doc.title,
                    "summary": target_doc.summary,
                    "kind": target_doc.data.kind(),
                    "revision": revision,
                    "relation": link.relation
                }));
            }
        }
        Ok(json!({
            "content": content,
            "related": related,
            "profile": profile,
            "annotations": annotations
        }))
    }

    pub async fn path(&self, user: &str, id: &str) -> Result<Value> {
        let (rev, doc) = self.get_doc(id).await?;
        let Content::Path {
            primary, branches, ..
        } = &doc.data
        else {
            return Err(Error::Invalid("not a learning path".into()));
        };
        let personal: Vec<Value> = sqlx::query_scalar(
            "SELECT branch FROM personal_path_branches WHERE learner_id = $1 AND path_id = $2 ORDER BY created_at",
        )
        .bind(user)
        .bind(id)
        .fetch_all(&self.pool)
        .await?;

        let mut ids: Vec<String> = primary
            .iter()
            .chain(branches.iter().flat_map(|b| b.topics.iter()))
            .cloned()
            .collect();
        for branch_val in &personal {
            let branch: Branch = serde_json::from_value(branch_val.clone())?;
            ids.extend(branch.topics);
        }
        ids.sort();
        ids.dedup();

        let mut topics = Vec::new();
        for topic_id in &ids {
            let (_, topic_doc) = self.get_doc(topic_id).await?;
            topics.push(json!({
                "id": topic_doc.id,
                "title": topic_doc.title,
                "summary": topic_doc.summary,
                "data": topic_doc.data
            }));
        }

        let activity: Vec<Value> = sqlx::query_scalar(
            "SELECT DISTINCT ON (item_id) \
             jsonb_build_object('item_id', item_id, 'event', event, 'occurred_at', occurred_at) \
             FROM learning_activity \
             WHERE learner_id = $1 AND item_id = ANY($2) AND event IN ('completed', 'skipped') \
             ORDER BY item_id, occurred_at DESC",
        )
        .bind(user)
        .bind(&ids)
        .fetch_all(&self.pool)
        .await?;

        Ok(json!({
            "revision": rev,
            "document": doc.public(),
            "topics": topics,
            "personal_branches": personal,
            "activity": activity
        }))
    }

    pub async fn recommendations(&self, user: &str) -> Result<Value> {
        let rows: Vec<Value> = sqlx::query_scalar(
            "SELECT to_jsonb(a) - 'learner_id' \
             FROM learning_artifacts a \
             WHERE learner_id = $1 AND status = 'open' \
               AND kind IN ('recommendation', 'path_proposal', 'question', 'gotcha') \
             ORDER BY created_at DESC \
             LIMIT 100",
        )
        .bind(user)
        .fetch_all(&self.pool)
        .await?;
        let profile = self.profile(user, None).await?;
        let gaps: Vec<_> = profile["understanding"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|v| matches!(v["state"].as_str(), Some("developing" | "review_needed")))
            .cloned()
            .collect();
        let targets: Vec<String> = gaps
            .iter()
            .filter_map(|v| v["target_id"].as_str().map(str::to_owned))
            .collect();
        let assessments: Vec<Value> = sqlx::query_scalar(
            r#"SELECT DISTINCT jsonb_build_object(
                'id', a.id,
                'title', a.document->>'title',
                'summary', a.document->>'summary',
                'kind', a.kind,
                'revision', a.revision
            )
            FROM published_content a
            JOIN content_links aq ON aq.source_id = a.id AND aq.source_revision = a.revision AND aq.relation = 'contains'
            JOIN published_content q ON q.id = aq.target_id AND q.kind = 'question'
            JOIN content_links qt ON qt.source_id = q.id AND qt.source_revision = q.revision AND qt.relation = 'assesses'
            WHERE a.kind = 'assessment' AND qt.target_id = ANY($1)
            LIMIT 30"#,
        )
        .bind(targets)
        .fetch_all(&self.pool)
        .await?;
        Ok(json!({
            "artifacts": rows,
            "gaps": gaps,
            "assessments": assessments
        }))
    }

    async fn validate_branch_for_path(
        &self,
        tx: &mut Transaction<'_, Postgres>,
        user: &str,
        path_id: &str,
        branch: &Branch,
    ) -> Result<()> {
        let (_, mut path) = self.get_doc(path_id).await?;
        let Content::Path { branches, .. } = &mut path.data else {
            return Err(Error::Invalid("proposal target must be a path".into()));
        };
        let existing: Vec<Value> = sqlx::query_scalar(
            "SELECT branch FROM personal_path_branches WHERE learner_id = $1 AND path_id = $2",
        )
        .bind(user)
        .bind(path_id)
        .fetch_all(&mut **tx)
        .await?;
        for b in existing {
            branches.push(serde_json::from_value(b)?);
        }
        branches.push(branch.clone());
        path.validate().map_err(Error::Invalid)?;

        for topic_id in &branch.topics {
            if !matches!(self.get_doc(topic_id).await?.1.data, Content::Topic { .. }) {
                return Err(Error::Invalid("branch must contain topics".into()));
            }
        }
        Ok(())
    }

    pub async fn apply_branch(&self, user: &str, id: Uuid) -> Result<Value> {
        let mut tx = self.pool.begin().await?;
        let row = sqlx::query(
            "SELECT target_id, payload FROM learning_artifacts \
             WHERE id = $1 AND learner_id = $2 AND kind = 'path_proposal' AND status = 'open' \
             FOR UPDATE",
        )
        .bind(id)
        .bind(user)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| Error::Missing("open path proposal".into()))?;
        let path_id: String = row.try_get("target_id")?;
        let payload: Value = row.try_get("payload")?;
        let mut branch: Branch = serde_json::from_value(payload)?;
        branch.id = format!("personal-{id}");

        self.validate_branch_for_path(&mut tx, user, &path_id, &branch)
            .await?;

        sqlx::query(
            "INSERT INTO personal_path_branches(id, learner_id, path_id, proposal_id, branch) \
             VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(Uuid::new_v4())
        .bind(user)
        .bind(path_id)
        .bind(id)
        .bind(serde_json::to_value(branch)?)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "UPDATE learning_artifacts SET status = 'accepted', updated_at = now() \
             WHERE id = $1 AND learner_id = $2",
        )
        .bind(id)
        .bind(user)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(json!({ "accepted": true, "proposal_id": id }))
    }
}
