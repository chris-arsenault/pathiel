use crate::{
    assessment::{EvaluationInput, ReviewAttemptInput},
    content::{SaveBranchRequest, Store},
    domain::*,
    error::{Error, Result},
    guide,
};
use serde::de::DeserializeOwned;
use serde_json::Value;
use uuid::Uuid;

// One shared domain-native application boundary for Web HTTP, Lambda, and MCP at full parity.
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
    v.get(key).and_then(Value::as_str).filter(|s| !s.is_empty())
}

fn required_uuid(v: &Value, key: &str) -> Result<Uuid> {
    Uuid::parse_str(required(v, key)?).map_err(|_| Error::Invalid(format!("invalid {key}")))
}

fn required_field(v: &Value, key: &str) -> Result<Value> {
    v.get(key)
        .cloned()
        .ok_or_else(|| Error::Invalid(format!("{key} required")))
}

fn optional_typed<T: DeserializeOwned + Default>(v: &Value, key: &str) -> Result<T> {
    let Some(val) = v.get(key) else {
        return Ok(T::default());
    };
    if val.is_null() {
        return Ok(T::default());
    }
    serde_json::from_value(val.clone()).map_err(|e| Error::Invalid(format!("invalid {key}: {e}")))
}

fn optional_i32(v: &Value, key: &str) -> Option<i32> {
    v.get(key).and_then(Value::as_i64).map(|n| n as i32)
}

fn build_provenance(user: &str, args: &Value, kind: &str) -> Result<RevisionProvenance> {
    Ok(RevisionProvenance {
        actor: user.to_owned(),
        kind: kind.to_owned(),
        provider: optional(args, "provider").map(str::to_owned),
        rationale: optional(args, "rationale").map(str::to_owned),
        citations: optional_typed(args, "citations")?,
        draft_id: None,
    })
}

fn build_upsert(
    args: &Value,
    data: Content,
    body_override: Option<String>,
    extra_links: Vec<Link>,
) -> Result<UpsertItem> {
    let mut links: Vec<Link> = optional_typed(args, "links")?;
    links.extend(extra_links);
    let body = body_override.unwrap_or_else(|| optional(args, "body").unwrap_or("").to_owned());
    let doc = Document {
        id: required(args, "id")?.to_owned(),
        title: required(args, "title")?.to_owned(),
        summary: optional(args, "summary").unwrap_or("").to_owned(),
        body,
        tags: optional_typed(args, "tags")?,
        links,
        data,
    };
    Ok(UpsertItem {
        collection: optional(args, "collection").map(str::to_owned),
        expected_revision: optional_i32(args, "expected_revision"),
        document: doc,
    })
}

fn parse_knowledge_item(args: &Value) -> Result<UpsertItem> {
    let kind = required(args, "kind")?;
    let data = match kind {
        "lesson" => Content::Lesson,
        "concept" => Content::Concept,
        "article" => Content::Article,
        "worked_example" => Content::WorkedExample,
        "term" => Content::Term {
            aliases: optional_typed(args, "aliases")?,
        },
        other => {
            return Err(Error::Invalid(format!(
                "invalid knowledge kind '{other}'; expected lesson, concept, term, article, or worked_example"
            )));
        }
    };
    build_upsert(args, data, None, Vec::new())
}

fn parse_resource_item(args: &Value) -> Result<UpsertItem> {
    let data = Content::Resource {
        url: required(args, "url")?.to_owned(),
        resource_type: required(args, "resource_type")?.to_owned(),
        authors: optional_typed(args, "authors")?,
        publication: optional(args, "publication").map(str::to_owned),
    };
    build_upsert(args, data, None, Vec::new())
}

fn parse_topic_item(args: &Value) -> Result<UpsertItem> {
    let prereqs: Vec<String> = optional_typed(args, "prerequisites")?;
    let extra_links: Vec<Link> = prereqs
        .into_iter()
        .map(|target_id| Link {
            target_id,
            relation: Relation::Prerequisite,
        })
        .collect();
    let data = Content::Topic {
        objectives: optional_typed(args, "objectives")?,
        materials: optional_typed(args, "materials")?,
        resources: optional_typed(args, "resources")?,
        assessments: optional_typed(args, "assessments")?,
        depth: optional(args, "depth").unwrap_or("").to_owned(),
    };
    build_upsert(args, data, None, extra_links)
}

fn parse_path_item(args: &Value) -> Result<UpsertItem> {
    let data = Content::Path {
        goal: required(args, "goal")?.to_owned(),
        primary: optional_typed(args, "primary")?,
        branches: optional_typed(args, "branches")?,
    };
    build_upsert(args, data, None, Vec::new())
}

fn parse_question_item(args: &Value) -> Result<UpsertItem> {
    let prompt = optional(args, "prompt")
        .or_else(|| optional(args, "body"))
        .ok_or_else(|| Error::Invalid("prompt (or body) required".into()))?
        .to_owned();
    let data = Content::Question {
        question_kind: serde_json::from_value(required_field(args, "question_kind")?)?,
        choices: optional_typed(args, "choices")?,
        answer: serde_json::from_value(required_field(args, "answer")?)?,
        explanation: optional(args, "explanation").unwrap_or("").to_owned(),
        targets: serde_json::from_value(required_field(args, "targets")?)?,
    };
    build_upsert(args, data, Some(prompt), Vec::new())
}

fn parse_assessment_item(args: &Value) -> Result<UpsertItem> {
    let data = Content::Assessment {
        mode: serde_json::from_value(required_field(args, "mode")?)?,
        questions: serde_json::from_value(required_field(args, "questions")?)?,
    };
    build_upsert(args, data, None, Vec::new())
}

fn parse_batch_item(item: &Value, default_collection: Option<&str>) -> Result<UpsertItem> {
    let kind = required(item, "kind")?;
    let mut parsed = match kind {
        "lesson" | "concept" | "term" | "article" | "worked_example" => parse_knowledge_item(item)?,
        "resource" => parse_resource_item(item)?,
        "topic" => parse_topic_item(item)?,
        "path" => parse_path_item(item)?,
        "question" => parse_question_item(item)?,
        "assessment" => parse_assessment_item(item)?,
        other => return Err(Error::Invalid(format!("unknown item kind '{other}'"))),
    };
    if parsed.collection.is_none() {
        parsed.collection = default_collection.map(str::to_owned);
    }
    Ok(parsed)
}

impl Application {
    async fn execute_authoring(
        &self,
        user: &str,
        operation: &str,
        args: &Value,
    ) -> Result<Option<Value>> {
        let store = &self.store;
        let result = match operation {
            "save_knowledge" => {
                let prov = build_provenance(user, args, "direct_write")?;
                store
                    .upsert_items(vec![parse_knowledge_item(args)?], &prov)
                    .await?
            }
            "save_resource" => {
                let prov = build_provenance(user, args, "direct_write")?;
                store
                    .upsert_items(vec![parse_resource_item(args)?], &prov)
                    .await?
            }
            "save_topic" => {
                let prov = build_provenance(user, args, "direct_write")?;
                store
                    .upsert_items(vec![parse_topic_item(args)?], &prov)
                    .await?
            }
            "save_path" => {
                let prov = build_provenance(user, args, "direct_write")?;
                store
                    .upsert_items(vec![parse_path_item(args)?], &prov)
                    .await?
            }
            "save_question" => {
                let prov = build_provenance(user, args, "direct_write")?;
                store
                    .upsert_items(vec![parse_question_item(args)?], &prov)
                    .await?
            }
            "save_assessment" => {
                let prov = build_provenance(user, args, "direct_write")?;
                store
                    .upsert_items(vec![parse_assessment_item(args)?], &prov)
                    .await?
            }
            "save_branch" => self.exec_save_branch(user, args).await?,
            "batch_save" => self.exec_batch_save(user, args).await?,
            _ => return Ok(None),
        };
        Ok(Some(result))
    }

    async fn exec_save_branch(&self, user: &str, args: &Value) -> Result<Value> {
        let path_id = required(args, "path_id")?;
        let scope = optional(args, "scope").unwrap_or("personal");
        let branch_id = optional(args, "branch_id")
            .or_else(|| optional(args, "id"))
            .ok_or_else(|| Error::Invalid("branch_id (or id) required".into()))?;
        let branch = Branch {
            id: branch_id.to_owned(),
            title: required(args, "title")?.to_owned(),
            description: optional(args, "description").unwrap_or("").to_owned(),
            from_topic: optional(args, "from_topic").map(str::to_owned),
            rejoin_topic: optional(args, "rejoin_topic").map(str::to_owned),
            topics: serde_json::from_value(required_field(args, "topics")?)?,
        };
        let prov = build_provenance(user, args, "direct_write")?;
        self.store
            .save_branch(SaveBranchRequest {
                user,
                path_id,
                branch,
                scope,
                expected_revision: optional_i32(args, "expected_revision"),
                provenance: &prov,
            })
            .await
    }

    async fn exec_batch_save(&self, user: &str, args: &Value) -> Result<Value> {
        let raw_items = args
            .get("items")
            .and_then(Value::as_array)
            .ok_or_else(|| Error::Invalid("items array required".into()))?;
        let default_col = optional(args, "collection");
        let mut items = Vec::with_capacity(raw_items.len());
        for raw in raw_items {
            items.push(parse_batch_item(raw, default_col)?);
        }
        let prov = build_provenance(user, args, "batch_write")?;
        self.store.upsert_items(items, &prov).await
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
            "start_review" => {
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
                            target_ids: optional_typed(args, "target_ids")?,
                            question_ids: optional_typed(args, "question_ids")?,
                            limit,
                        },
                    )
                    .await?
            }
            "get_attempt" => {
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
            "record_session" => store.session(user, serde_json::from_value(args)?).await?,
            "list_sessions" => {
                let limit = args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|v| v as usize)
                    .unwrap_or(30);
                store.sessions(user, limit).await?
            }
            "save_note" => store.save_note(user, serde_json::from_value(args)?).await?,
            "list_notes" => {
                store
                    .list_notes(
                        user,
                        optional(&args, "target_id"),
                        optional(&args, "kind"),
                        optional(&args, "status"),
                    )
                    .await?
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
            "get_learner_profile" => store.profile(user, optional(&args, "target_id")).await?,
            _ => return Ok(None),
        };
        Ok(Some(result))
    }

    pub async fn execute(&self, user: &str, operation: &str, args: Value) -> Result<Value> {
        match operation {
            "orient" => return self.store.orient(user).await,
            "guide" => return guide::guide(optional(&args, "topic")),
            "search" => {
                return self
                    .store
                    .search(
                        optional(&args, "query").unwrap_or(""),
                        optional(&args, "kind"),
                        optional(&args, "tag"),
                    )
                    .await;
            }
            "read" => {
                let include_personal = args
                    .get("include_personal")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                return self
                    .store
                    .read(user, required(&args, "id")?, include_personal)
                    .await;
            }
            "get_path" => return self.store.path(user, required(&args, "id")?).await,
            _ => {}
        }

        if let Some(res) = self.execute_authoring(user, operation, &args).await? {
            return Ok(res);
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
