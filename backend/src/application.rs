use crate::{
    assessment::EvaluationInput,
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

impl Application {
    async fn propose_content(&self, user: &str, args: &Value) -> Result<Value> {
        let entry: Entry = serde_json::from_value(required_field(args, "entry")?)?;
        entry.document.validate().map_err(Error::Invalid)?;
        let payload = json!({
            "package_id": required(args, "package_id")?,
            "entry": entry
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
                    title: "Content proposal".into(),
                    summary: entry.document.summary.clone(),
                    source,
                    artifacts: vec![ArtifactInput {
                        target_id: target,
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

    async fn propose_path_change(&self, user: &str, args: &Value) -> Result<Value> {
        let path_id = required(args, "path_id")?;
        let (_, path) = self.store.get_doc(path_id).await?;
        if !matches!(path.data, Content::Path { .. }) {
            return Err(Error::Invalid("not a path".into()));
        }
        let branch: Branch = serde_json::from_value(required_field(args, "branch")?)?;
        let source = serde_json::from_value(required_field(args, "source")?)?;
        self.store
            .session(
                user,
                SessionInput {
                    title: "Curriculum proposal".into(),
                    summary: branch.description.clone(),
                    source,
                    artifacts: vec![ArtifactInput {
                        target_id: Some(path_id.into()),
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

    async fn execute_learner(
        &self,
        user: &str,
        operation: &str,
        args: Value,
    ) -> Result<Option<Value>> {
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
            "record_learning_session" => store.session(user, serde_json::from_value(args)?).await?,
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
                    )
                    .await;
            }
            "get_content" => return self.store.get(required(&args, "id")?).await,
            "propose_content" => return self.propose_content(user, &args).await,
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
