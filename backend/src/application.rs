use crate::{
    assessment::{EvaluationInput, ReviewAttemptInput},
    content::Store,
    domain::*,
    error::{Error, Result},
};
use serde_json::{Value, json};
use uuid::Uuid;

// One semantic application boundary for HTTP, Lambda, MCP, and future adapters.
#[derive(Clone)]
pub struct Application {
    pub store: Store,
}

fn required<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    v.get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| Error::Invalid(format!("{key} required")))
}

fn optional<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

fn required_uuid(v: &Value, key: &str) -> Result<Uuid> {
    Uuid::parse_str(required(v, key)?).map_err(|_| Error::Invalid(format!("invalid {key}")))
}

fn required_field(v: &Value, key: &str) -> Result<Value> {
    v.get(key)
        .cloned()
        .ok_or_else(|| Error::Invalid(format!("{key} required")))
}

fn optional_string_list(v: &Value, key: &str) -> Result<Vec<String>> {
    let Some(val) = v.get(key) else {
        return Ok(Vec::new());
    };
    if val.is_null() {
        return Ok(Vec::new());
    }
    serde_json::from_value(val.clone()).map_err(|_| Error::Invalid(format!("invalid {key}")))
}

impl Application {
    async fn propose_content(&self, user: &str, args: &Value) -> Result<Value> {
        let package_id = required(args, "package_id")?;
        if !valid_id(package_id) {
            return Err(Error::Invalid("invalid package_id".into()));
        }
        let entry: Entry = serde_json::from_value(required_field(args, "entry")?)?;
        entry.document.validate().map_err(Error::Invalid)?;
        let related_ids = bundle_affected_ids(std::slice::from_ref(&entry), None);
        let payload = json!({
            "package_id": package_id,
            "entries": [&entry],
            "entry": &entry,
            "rationale": optional(args, "rationale"),
            "citations": optional_string_list(args, "citations")?
        });
        let target = self
            .store
            .get_doc(&entry.document.id)
            .await
            .ok()
            .map(|(_, d)| d.id);
        let source = serde_json::from_value(required_field(args, "source")?)?;
        self.store
            .session(
                user,
                SessionInput {
                    title: format!("Content draft: {}", entry.document.title),
                    summary: entry.document.summary.clone(),
                    source,
                    idempotency_key: optional(args, "idempotency_key").map(str::to_owned),
                    artifacts: vec![ArtifactInput {
                        target_id: target,
                        related_ids,
                        kind: "content_draft".into(),
                        title: entry.document.title,
                        body: entry.document.body,
                        payload,
                    }],
                    evidence: vec![],
                },
            )
            .await
    }

    async fn propose_content_bundle(&self, user: &str, args: Value) -> Result<Value> {
        let bundle: DraftBundleInput = serde_json::from_value(args)?;
        if !valid_id(&bundle.package_id) || bundle.title.trim().is_empty() {
            return Err(Error::Invalid("invalid draft bundle metadata".into()));
        }
        if bundle.entries.is_empty() {
            return Err(Error::Invalid(
                "content bundle requires at least one entry".into(),
            ));
        }
        for entry in &bundle.entries {
            entry.document.validate().map_err(Error::Invalid)?;
        }
        if let Some(bp) = &bundle.branch_proposal {
            let (_, path_doc) = self.store.get_doc(&bp.path_id).await?;
            if !matches!(path_doc.data, Content::Path { .. }) {
                return Err(Error::Invalid(
                    "branch_proposal path_id must be a path".into(),
                ));
            }
            if !valid_id(&bp.branch.id) || bp.branch.topics.is_empty() {
                return Err(Error::Invalid("invalid branch_proposal".into()));
            }
        }
        let related_ids = bundle_affected_ids(&bundle.entries, bundle.branch_proposal.as_ref());
        let mut target = None;
        for id in &related_ids {
            if self.store.get_doc(id).await.is_ok() {
                target = Some(id.clone());
                break;
            }
        }
        let payload = json!({
            "package_id": bundle.package_id,
            "package_title": bundle.package_title,
            "package_version": bundle.package_version,
            "rationale": bundle.rationale,
            "citations": bundle.citations,
            "entries": bundle.entries,
            "branch_proposal": bundle.branch_proposal
        });
        let summary = if bundle.rationale.trim().is_empty() {
            format!("{} linked content entries", bundle.entries.len())
        } else {
            bundle.rationale.clone()
        };
        self.store
            .session(
                user,
                SessionInput {
                    title: format!("Content draft bundle: {}", bundle.title),
                    summary: summary.clone(),
                    source: bundle.source,
                    idempotency_key: bundle.idempotency_key,
                    artifacts: vec![ArtifactInput {
                        target_id: target,
                        related_ids,
                        kind: "content_draft".into(),
                        title: bundle.title,
                        body: summary,
                        payload,
                    }],
                    evidence: vec![],
                },
            )
            .await
    }

    async fn propose_path_change(&self, user: &str, args: &Value) -> Result<Value> {
        let path_id = required(args, "path_id")?;
        let (_, path) = self.store.get_doc(path_id).await?;
        if !matches!(path.data, Content::Path { .. }) {
            return Err(Error::Invalid("not a path".into()));
        }
        let branch: Branch = serde_json::from_value(required_field(args, "branch")?)?;
        let source = serde_json::from_value(required_field(args, "source")?)?;
        let mut related_ids = branch.topics.clone();
        related_ids.push(path_id.to_owned());
        self.store
            .session(
                user,
                SessionInput {
                    title: "Curriculum proposal".into(),
                    summary: branch.description.clone(),
                    source,
                    idempotency_key: optional(args, "idempotency_key").map(str::to_owned),
                    artifacts: vec![ArtifactInput {
                        target_id: Some(path_id.into()),
                        related_ids,
                        kind: "path_proposal".into(),
                        title: branch.title.clone(),
                        body: branch.description.clone(),
                        payload: serde_json::to_value(branch)?,
                    }],
                    evidence: vec![],
                },
            )
            .await
    }

    async fn execute_assessment(
        &self,
        user: &str,
        operation: &str,
        args: &Value,
    ) -> Result<Option<Value>> {
        let store = &self.store;
        let result = match operation {
            "start_assessment" => store.start_attempt(user, required(args, "id")?).await?,
            "start_review_attempt" => {
                let limit = args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|v| v as usize)
                    .unwrap_or(5);
                store
                    .start_review_attempt(
                        user,
                        ReviewAttemptInput {
                            title: optional(args, "title").map(str::to_owned),
                            target_ids: optional_string_list(args, "target_ids")?,
                            question_ids: optional_string_list(args, "question_ids")?,
                            limit,
                        },
                    )
                    .await?
            }
            "get_assessment" => {
                store
                    .attempt(user, required_uuid(args, "attempt_id")?)
                    .await?
            }
            "list_attempts" => store.attempts(user).await?,
            "record_answer" => {
                store
                    .answer(
                        user,
                        required_uuid(args, "attempt_id")?,
                        required(args, "question_id")?,
                        required_field(args, "answer")?,
                    )
                    .await?
            }
            "submit_assessment" => {
                store
                    .submit(user, required_uuid(args, "attempt_id")?)
                    .await?
            }
            "evaluate_answer" => {
                let evaluation: EvaluationInput =
                    serde_json::from_value(required_field(args, "evaluation")?)?;
                store
                    .evaluate(
                        user,
                        required_uuid(args, "attempt_id")?,
                        required(args, "question_id")?,
                        evaluation,
                    )
                    .await?
            }
            _ => return Ok(None),
        };
        Ok(Some(result))
    }

    async fn execute_session_ops(
        &self,
        user: &str,
        operation: &str,
        args: Value,
    ) -> Result<Option<Value>> {
        let store = &self.store;
        let result = match operation {
            "record_learning_session" => store.session(user, serde_json::from_value(args)?).await?,
            "list_sessions" => {
                let limit = args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|v| v as usize)
                    .unwrap_or(30);
                store.sessions(user, limit).await?
            }
            "correct_evidence" => {
                let source: Source = serde_json::from_value(required_field(&args, "source")?)?;
                store
                    .correct_evidence(
                        user,
                        required_uuid(&args, "supersedes_id")?,
                        required(&args, "outcome")?,
                        required(&args, "detail")?,
                        source,
                    )
                    .await?
            }
            _ => return Ok(None),
        };
        Ok(Some(result))
    }

    async fn execute_learner(
        &self,
        user: &str,
        operation: &str,
        args: Value,
    ) -> Result<Option<Value>> {
        if let Some(res) = self
            .execute_session_ops(user, operation, args.clone())
            .await?
        {
            return Ok(Some(res));
        }
        let store = &self.store;
        let result = match operation {
            "get_learning_path" => store.path(user, required(&args, "id")?).await?,
            "get_learning_context" => store.learning_context(user, required(&args, "id")?).await?,
            "get_learner_profile" => store.profile(user, optional(&args, "target_id")).await?,
            "record_activity" => {
                store
                    .activity(
                        user,
                        required(&args, "id")?,
                        required(&args, "event")?,
                        optional(&args, "path_id"),
                    )
                    .await?
            }
            "list_annotations" => store.artifacts(user, optional(&args, "target_id")).await?,
            "manage_annotations" => {
                store
                    .edit_artifact(
                        user,
                        required_uuid(&args, "id")?,
                        optional(&args, "title"),
                        optional(&args, "body"),
                        optional(&args, "status"),
                    )
                    .await?
            }
            "get_recommendations" => store.recommendations(user).await?,
            _ => return Ok(None),
        };
        Ok(Some(result))
    }

    pub async fn execute(&self, user: &str, operation: &str, args: Value) -> Result<Value> {
        match operation {
            "search_knowledge" => {
                return self
                    .store
                    .search(
                        optional(&args, "query").unwrap_or(""),
                        optional(&args, "kind"),
                        optional(&args, "tag"),
                    )
                    .await;
            }
            "list_content_inventory" => {
                return self
                    .store
                    .inventory(optional(&args, "package_id"), optional(&args, "kind"))
                    .await;
            }
            "get_content" => return self.store.get(required(&args, "id")?).await,
            "propose_content" => return self.propose_content(user, &args).await,
            "propose_content_bundle" => return self.propose_content_bundle(user, args).await,
            "propose_path_change" => return self.propose_path_change(user, &args).await,
            "apply_path_change" => {
                return self
                    .store
                    .apply_branch(user, required_uuid(&args, "proposal_id")?)
                    .await;
            }
            _ => {}
        }

        if let Some(res) = self.execute_assessment(user, operation, &args).await? {
            return Ok(res);
        }
        if let Some(res) = self.execute_learner(user, operation, args).await? {
            return Ok(res);
        }
        Err(Error::Missing(format!("unknown operation {operation}")))
    }
}
