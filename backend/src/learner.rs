use crate::{
    content::Store,
    domain::*,
    error::{Error, Result},
};
use serde_json::{Value, json};
use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

fn stamp_source(source: &Source, user: &str) -> Result<Value> {
    let mut val = serde_json::to_value(source)?;
    if let Some(obj) = val.as_object_mut() {
        obj.insert("recorded_by".into(), json!(user));
    }
    Ok(val)
}

async fn fetch_existing_session(
    tx: &mut Transaction<'_, Postgres>,
    user: &str,
    key: &str,
) -> Result<Option<Value>> {
    let existing: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM learning_sessions WHERE learner_id = $1 AND idempotency_key = $2",
    )
    .bind(user)
    .bind(key)
    .fetch_optional(&mut **tx)
    .await?;
    let Some(session_id) = existing else {
        return Ok(None);
    };
    let artifacts: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM learning_artifacts WHERE session_id = $1 ORDER BY created_at",
    )
    .bind(session_id)
    .fetch_all(&mut **tx)
    .await?;
    let evidence: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM learning_evidence WHERE session_id = $1 ORDER BY created_at",
    )
    .bind(session_id)
    .fetch_all(&mut **tx)
    .await?;
    Ok(Some(json!({
        "session_id": session_id,
        "artifacts": artifacts,
        "evidence": evidence,
        "replayed": true
    })))
}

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
             (id, learner_id, session_id, target_id, related_ids, kind, title, body, payload, source) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        )
        .bind(id)
        .bind(user)
        .bind(session_id)
        .bind(artifact.target_id)
        .bind(&artifact.related_ids)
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
        let source = stamp_source(&input.source, user)?;
        let idempotency_key = input
            .idempotency_key
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let mut tx = self.pool.begin().await?;
        if let Some(key) = &idempotency_key
            && let Some(replayed) = fetch_existing_session(&mut tx, user, key).await?
        {
            return Ok(replayed);
        }
        let session_id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO learning_sessions(id, learner_id, title, summary, source, idempotency_key) \
             VALUES ($1, $2, $3, $4, $5, $6)",
        )
        .bind(session_id)
        .bind(user)
        .bind(input.title)
        .bind(input.summary)
        .bind(&source)
        .bind(idempotency_key)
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
            "evidence": evidence,
            "replayed": false
        }))
    }

    pub async fn sessions(&self, user: &str, limit: usize) -> Result<Value> {
        let cap = limit.clamp(1, 100) as i64;
        let rows: Vec<Value> = sqlx::query_scalar(
            r#"SELECT (to_jsonb(s) - 'learner_id') || jsonb_build_object(
                'artifacts', coalesce((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', a.id, 'kind', a.kind, 'title', a.title, 'status', a.status, 'target_id', a.target_id
                    ) ORDER BY a.created_at)
                    FROM learning_artifacts a WHERE a.session_id = s.id
                ), '[]'::jsonb),
                'evidence', coalesce((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', e.id, 'target_id', e.target_id, 'objective_id', e.objective_id,
                        'outcome', e.outcome, 'dimension', e.dimension, 'detail', e.detail
                    ) ORDER BY e.created_at)
                    FROM learning_evidence e WHERE e.session_id = s.id
                ), '[]'::jsonb)
            )
            FROM learning_sessions s
            WHERE s.learner_id = $1
            ORDER BY s.created_at DESC
            LIMIT $2"#,
        )
        .bind(user)
        .bind(cap)
        .fetch_all(&self.pool)
        .await?;
        Ok(json!(rows))
    }

    pub async fn correct_evidence(
        &self,
        user: &str,
        supersedes_id: Uuid,
        outcome: &str,
        detail: &str,
        source: Source,
    ) -> Result<Value> {
        if !matches!(
            outcome,
            "familiar" | "success" | "difficulty" | "correction"
        ) || detail.trim().is_empty()
        {
            return Err(Error::Invalid("invalid evidence correction".into()));
        }
        let mut tx = self.pool.begin().await?;
        let prev = sqlx::query(
            "SELECT target_id, objective_id, dimension FROM learning_evidence \
             WHERE id = $1 AND learner_id = $2 FOR UPDATE",
        )
        .bind(supersedes_id)
        .bind(user)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| Error::Missing("evidence record".into()))?;
        let target_id: String = prev.get("target_id");
        let objective_id: Option<String> = prev.get("objective_id");
        let dimension: String = prev.get("dimension");
        let stamped = stamp_source(&source, user)?;
        let new_id = Uuid::new_v4();
        let row: Value = sqlx::query_scalar(
            "INSERT INTO learning_evidence \
             (id, learner_id, target_id, objective_id, outcome, dimension, detail, source, supersedes_id) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) \
             RETURNING to_jsonb(learning_evidence) - 'learner_id'",
        )
        .bind(new_id)
        .bind(user)
        .bind(target_id)
        .bind(objective_id)
        .bind(outcome)
        .bind(dimension)
        .bind(detail)
        .bind(stamped)
        .bind(supersedes_id)
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn artifacts(&self, user: &str, target: Option<&str>) -> Result<Value> {
        let rows: Vec<Value> = sqlx::query_scalar(
            "SELECT to_jsonb(a) - 'learner_id' \
             FROM learning_artifacts a \
             WHERE learner_id = $1 AND ($2::text IS NULL OR target_id = $2 OR $2 = ANY(related_ids)) \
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
            r#"WITH active AS (
                SELECT *
                FROM learning_evidence e
                WHERE learner_id = $1 AND ($2::text IS NULL OR target_id = $2)
                  AND NOT EXISTS (SELECT 1 FROM learning_evidence n WHERE n.learner_id = e.learner_id AND n.supersedes_id = e.id)
            ),
            stats AS (
                SELECT target_id, coalesce(objective_id, '') AS obj_key, dimension,
                       count(*)::int AS evidence_count,
                       count(*) FILTER (WHERE outcome = 'difficulty')::int AS difficulty_count,
                       (bool_or(outcome = 'success') AND bool_or(outcome = 'difficulty')) AS has_conflict
                FROM active
                GROUP BY target_id, coalesce(objective_id, ''), dimension
            ),
            recent AS (
                SELECT DISTINCT ON (target_id, coalesce(objective_id, ''), dimension) *
                FROM active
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
                'rationale', CASE
                    WHEN r.outcome = 'difficulty' THEN 'Recent evidence recorded difficulty; revisit or practice before moving on.'
                    WHEN r.outcome = 'success' AND r.evaluation_id IS NOT NULL AND r.dimension NOT IN ('recognition', 'recall') AND r.created_at < now() - interval '30 days' THEN 'Evaluation-backed demonstration is over 30 days old and due for review.'
                    WHEN r.outcome = 'success' AND r.evaluation_id IS NOT NULL AND r.dimension NOT IN ('recognition', 'recall') THEN 'Demonstrated through an evaluated assessment beyond recognition/recall.'
                    WHEN r.outcome = 'success' THEN 'Success is self-reported, tutor-observed, or recall-only; complete an evaluated application/derivation check.'
                    ELSE 'Exposure or familiarity recorded without evaluated demonstration.'
                END,
                'evidence_count', s.evidence_count,
                'difficulty_count', s.difficulty_count,
                'has_conflict', s.has_conflict,
                'last_source', r.source,
                'detail', r.detail,
                'last_evidence', r.created_at
            )
            FROM recent r
            JOIN stats s ON s.target_id = r.target_id AND s.obj_key = coalesce(r.objective_id, '') AND s.dimension = r.dimension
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

    fn split_context_artifacts(all: &Value) -> (Vec<Value>, Vec<Value>) {
        let mut annotations = Vec::new();
        let mut drafts = Vec::new();
        for item in all.as_array().into_iter().flatten() {
            if item["kind"] == "content_draft" && item["status"] == "open" {
                drafts.push(item.clone());
            } else if item["kind"] != "content_draft" {
                annotations.push(item.clone());
            }
        }
        (annotations, drafts)
    }

    async fn resolve_personal_branches(
        &self,
        personal_raw: Vec<Value>,
        canonical_ids: &std::collections::HashSet<&String>,
        ids: &mut Vec<String>,
    ) -> Result<Vec<Value>> {
        let mut personal = Vec::with_capacity(personal_raw.len());
        for mut branch_val in personal_raw {
            let branch: Branch = serde_json::from_value(branch_val.clone())?;
            let anchors_ok = branch
                .from_topic
                .as_ref()
                .is_none_or(|t| canonical_ids.contains(t))
                && branch
                    .rejoin_topic
                    .as_ref()
                    .is_none_or(|t| canonical_ids.contains(t));
            let mut topics_ok = true;
            for topic_id in &branch.topics {
                if self.get_doc(topic_id).await.is_ok() {
                    ids.push(topic_id.clone());
                } else {
                    topics_ok = false;
                }
            }
            if let Some(obj) = branch_val.as_object_mut() {
                obj.insert("compatible".into(), json!(anchors_ok && topics_ok));
            }
            personal.push(branch_val);
        }
        Ok(personal)
    }

    pub async fn learning_context(&self, user: &str, id: &str) -> Result<Value> {
        let content = self.get(id).await?;
        let profile = self.profile(user, Some(id)).await?;
        let all_artifacts = self.artifacts(user, Some(id)).await?;
        let (annotations, drafts) = Self::split_context_artifacts(&all_artifacts);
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
            "annotations": annotations,
            "drafts": drafts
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
        let personal_raw: Vec<Value> = sqlx::query_scalar(
            "SELECT branch FROM personal_path_branches WHERE learner_id = $1 AND path_id = $2 ORDER BY created_at",
        )
        .bind(user)
        .bind(id)
        .fetch_all(&self.pool)
        .await?;

        let canonical_ids: std::collections::HashSet<&String> = primary
            .iter()
            .chain(branches.iter().flat_map(|b| b.topics.iter()))
            .collect();
        let mut ids: Vec<String> = canonical_ids.iter().map(|s| (*s).clone()).collect();
        let personal = self
            .resolve_personal_branches(personal_raw, &canonical_ids, &mut ids)
            .await?;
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

        let understanding: Vec<Value> = sqlx::query_scalar(
            r#"WITH recent AS (
                SELECT DISTINCT ON (target_id, coalesce(objective_id, ''), dimension) *
                FROM learning_evidence e
                WHERE learner_id = $1 AND target_id = ANY($2)
                  AND NOT EXISTS (SELECT 1 FROM learning_evidence n WHERE n.learner_id = e.learner_id AND n.supersedes_id = e.id)
                ORDER BY target_id, coalesce(objective_id, ''), dimension, created_at DESC
            )
            SELECT jsonb_build_object(
                'target_id', target_id,
                'objective_id', objective_id,
                'dimension', dimension,
                'state', CASE
                    WHEN outcome = 'difficulty' THEN 'developing'
                    WHEN outcome = 'success' AND evaluation_id IS NOT NULL AND dimension NOT IN ('recognition', 'recall') AND created_at < now() - interval '30 days' THEN 'review_needed'
                    WHEN outcome = 'success' AND evaluation_id IS NOT NULL AND dimension NOT IN ('recognition', 'recall') THEN 'demonstrated'
                    WHEN outcome = 'success' THEN 'developing'
                    ELSE 'familiar'
                END,
                'last_evidence', created_at
            )
            FROM recent"#,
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
            "activity": activity,
            "understanding": understanding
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
        let pending_evaluations: Vec<Value> = sqlx::query_scalar(
            r#"SELECT jsonb_build_object(
                'attempt_id', a.id,
                'attempt_title', coalesce(ar.document->>'title', a.custom_title, a.assessment_id),
                'mode', a.mode,
                'submitted_at', a.submitted_at,
                'question_id', q.question_id,
                'question_title', qr.document->>'title'
            )
            FROM assessment_attempts a
            JOIN attempt_questions q ON q.attempt_id = a.id
            JOIN content_revisions qr ON qr.item_id = q.question_id AND qr.revision = q.question_revision
            LEFT JOIN content_revisions ar ON ar.item_id = a.assessment_id AND ar.revision = a.assessment_revision
            WHERE a.learner_id = $1
              AND a.submitted_at IS NOT NULL
              AND qr.document->'data'->'answer'->>'type' = 'rubric'
              AND NOT EXISTS (
                  SELECT 1 FROM answer_evaluations e
                  WHERE e.attempt_id = a.id AND e.question_id = q.question_id
              )
            ORDER BY a.submitted_at DESC
            LIMIT 30"#,
        )
        .bind(user)
        .fetch_all(&self.pool)
        .await?;
        Ok(json!({
            "artifacts": rows,
            "gaps": gaps,
            "assessments": assessments,
            "pending_evaluations": pending_evaluations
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
