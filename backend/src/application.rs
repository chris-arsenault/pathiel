use crate::{
    assessment::{EvaluationInput, ReviewAttemptInput},
    auth::{Actor, Role},
    content::{SaveBranchRequest, SearchPage, Store},
    deletion::DeleteItem,
    domain::*,
    error::{Error, Result},
    guide,
};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use uuid::Uuid;

// One shared domain-native application boundary for Web HTTP, Lambda, and MCP at full parity.
#[derive(Clone)]
pub struct Application {
    pub store: Store,
    pub owner_subject: Option<String>,
}

impl Application {
    pub fn new(store: Store, owner_subject: Option<String>) -> Self {
        let owner_subject = owner_subject
            .map(|s| s.trim().to_owned())
            .filter(|s| !s.is_empty());
        Self {
            store,
            owner_subject,
        }
    }

    pub async fn resolve_actor(&self, sub: &str) -> Result<Actor> {
        let is_owner = self.owner_subject.as_deref() == Some(sub);
        let role = if is_owner || self.store.is_author(sub).await? {
            Role::Author
        } else {
            Role::Learner
        };
        Ok(Actor::authenticated(sub, role))
    }
}

#[derive(Clone, Copy)]
pub(crate) enum Client {
    Web,
    Tutor,
}

impl Client {
    fn attribute(self, operation: &str, args: &mut Value) {
        let (record, kind) = match operation {
            "record_session" | "save_note" | "correct_evidence" => (
                args.as_object_mut(),
                match self {
                    Self::Web => "self_report",
                    Self::Tutor => "tutor_observation",
                },
            ),
            "evaluate_answer" => (
                args.get_mut("evaluation").and_then(Value::as_object_mut),
                match self {
                    Self::Web => "self_assessment",
                    Self::Tutor => "tutor_evaluation",
                },
            ),
            _ => return,
        };
        if let Some(fields) = record {
            fields
                .entry("source")
                .or_insert_with(|| json!({"kind":kind}));
        }
    }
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

fn expected_revision(args: &Value) -> Result<Option<i32>> {
    let revision: Option<i32> = optional_typed(args, "expected_revision")?;
    if revision.is_some_and(|rev| rev < 1) {
        return Err(Error::Invalid("expected_revision must be positive".into()));
    }
    Ok(revision)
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

/// Restore omitted authoring fields from the locked, unredacted document.
/// Lists and nested values (notably answer keys) are replaced as units.
fn edit_fields(mut current: Value, edits: &Value) -> Result<Value> {
    let data = current["data"].take();
    let fields = current
        .as_object_mut()
        .ok_or_else(|| Error::Invalid("invalid document".into()))?;
    fields.remove("data");
    fields.insert("kind".into(), data["type"].clone());
    for (key, value) in data.as_object().into_iter().flatten() {
        if key != "type" {
            fields.insert(key.clone(), value.clone());
        }
    }
    if data["type"] == "topic" {
        merge_topic_links(fields, edits);
    }
    if data["type"] == "question" && edits.get("prompt").is_some() {
        fields.remove("body");
    }
    for (key, value) in edits.as_object().into_iter().flatten() {
        fields.insert(key.clone(), value.clone());
    }
    Ok(current)
}

// Topic prerequisites are stored as links but independently editable.
fn merge_topic_links(fields: &mut serde_json::Map<String, Value>, edits: &Value) {
    let Some(links) = fields.get_mut("links").and_then(Value::as_array_mut) else {
        return;
    };
    if edits.get("prerequisites").is_some() {
        links.retain(|link| link["relation"] != "prerequisite");
    } else if let Some(replacement) = edits.get("links").and_then(Value::as_array)
        && !replacement
            .iter()
            .any(|link| link["relation"] == "prerequisite")
    {
        let ids: Vec<_> = links
            .iter()
            .filter(|link| link["relation"] == "prerequisite")
            .map(|link| link["target_id"].clone())
            .collect();
        fields.insert("prerequisites".into(), Value::Array(ids));
    }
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
        guard: if args.get("expected_revision").is_none() {
            RevisionGuard::Current
        } else {
            RevisionGuard::Match(expected_revision(args)?)
        },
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
        difficulty: optional_typed(args, "difficulty")?,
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
        questions: optional_typed(args, "questions")?,
        draws: optional_typed(args, "draws")?,
        shuffle: optional_typed(args, "shuffle")?,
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

fn parse_deletions(operation: &str, args: &Value) -> Result<Vec<DeleteItem>> {
    if operation == "batch_delete" {
        return serde_json::from_value(required_field(args, "items")?)
            .map_err(|e| Error::Invalid(format!("invalid deletion items: {e}")));
    }
    let kind = match operation {
        "delete_question" => "question",
        "delete_assessment" => "assessment",
        _ => return Err(Error::Invalid("unknown deletion operation".into())),
    };
    let expected_revision = expected_revision(args)?;
    Ok(vec![DeleteItem {
        kind: kind.into(),
        id: required(args, "id")?.to_owned(),
        expected_revision,
    }])
}

fn is_single_upsert(operation: &str) -> bool {
    matches!(
        operation,
        "save_knowledge"
            | "save_resource"
            | "save_topic"
            | "save_path"
            | "save_question"
            | "save_assessment"
    )
}

fn parse_single_upsert(operation: &str, args: &Value) -> Result<UpsertItem> {
    match operation {
        "save_knowledge" => parse_knowledge_item(args),
        "save_resource" => parse_resource_item(args),
        "save_topic" => parse_topic_item(args),
        "save_path" => parse_path_item(args),
        "save_question" => parse_question_item(args),
        "save_assessment" => parse_assessment_item(args),
        _ => Err(Error::Missing(format!("unknown operation {operation}"))),
    }
}

impl Application {
    async fn execute_public(
        &self,
        actor: &Actor,
        operation: &str,
        args: &Value,
    ) -> Result<Option<Value>> {
        let result = match operation {
            "orient" if args["mode"] == "author" => {
                actor.require_author()?;
                json!({"mode":"author","actor":actor.summary(),"collections":self.store.packages().await?})
            }
            "orient" if args.get("mode").is_none() || args["mode"]=="learner" => self.store.orient(actor).await?,
            "orient" => return Err(Error::Invalid("use learner or author orientation. Independent reviews require the study-specific MCP URL".into())),
            "guide" => guide::guide(optional(args, "topic"))?,
            "search" => {
                let kind = optional(args, "kind");
                if kind == Some("question") {
                    actor.require_author()?;
                }
                let difficulty: Option<Difficulty> = optional_typed(args, "difficulty")?;
                if difficulty.is_some() && kind != Some("question") {
                    return Err(Error::Invalid("difficulty requires kind=question".into()));
                }
                self.store
                    .search_page(SearchPage {
                        query: optional(args, "query").unwrap_or(""),
                        kind,
                        tag: optional(args, "tag"),
                        collection: optional(args, "collection"),
                        offset: optional_typed(args, "offset")?,
                        difficulty,
                    })
                    .await?
            }
            "read" => {
                let include_personal = args
                    .get("include_personal")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                self.store
                    .read(actor.user_id(), required(args, "id")?, include_personal)
                    .await?
            }
            "get_path" => {
                self.store
                    .path(actor.user_id(), required(args, "id")?)
                    .await?
            }
            "preview_assessment" => self.store.preview_assessment(required(args, "id")?).await?,
            "check_practice_answer" => {
                self.store
                    .check_practice_answer(
                        required(args, "question_id")?,
                        optional_i32(args, "question_revision"),
                        required_field(args, "answer")?,
                    )
                    .await?
            }
            _ => return Ok(None),
        };
        Ok(Some(result))
    }

    async fn execute_review(
        &self,
        actor: &Actor,
        operation: &str,
        args: &Value,
    ) -> Result<Option<Value>> {
        fn parse<T: DeserializeOwned>(args: &Value) -> Result<T> {
            serde_json::from_value(args.clone()).map_err(|e| Error::Invalid(e.to_string()))
        }
        let result = match operation {
            "read_for_authoring" => {
                actor.require_author()?;
                let (revision, document) = self.store.get_doc(required(args, "id")?).await?;
                json!({"revision":revision,"document":document})
            }
            "start_blind_study" => {
                self.store
                    .start_blind_study(actor.require_author()?, parse(args)?)
                    .await?
            }
            "list_blind_studies" => {
                self.store
                    .list_blind_studies(actor.require_author()?)
                    .await?
            }
            "get_blind_study" => {
                self.store
                    .get_blind_study(actor.require_author()?, parse(args)?)
                    .await?
            }
            "commit_blind_review" => {
                self.store
                    .commit_blind_review(actor.require_author()?, parse(args)?)
                    .await?
            }
            _ => return Ok(None),
        };
        Ok(Some(result))
    }

    async fn execute_authoring(
        &self,
        actor: &Actor,
        operation: &str,
        args: &Value,
    ) -> Result<Option<Value>> {
        if operation == "save_branch" {
            return Ok(Some(self.exec_save_branch(actor, args).await?));
        }
        if operation == "delete_question_bank" {
            let user = actor.require_author()?;
            let collection = required(args, "collection")?;
            if !valid_id(collection) || args.as_object().is_none_or(|o| o.len() != 1) {
                return Err(Error::Invalid(
                    "supply only the exact collection ID to delete its entire question bank".into(),
                ));
            }
            let prov = RevisionProvenance::authoring(user, operation);
            return Ok(Some(
                self.store.delete_question_bank(collection, &prov).await?,
            ));
        }
        if matches!(
            operation,
            "delete_question" | "delete_assessment" | "batch_delete"
        ) {
            let user = actor.require_author()?;
            let items = parse_deletions(operation, args)?;
            let prov = build_provenance(user, args, operation)?;
            return Ok(Some(self.store.delete_items(items, &prov).await?));
        }
        if operation == "batch_save" {
            let user = actor.require_author()?;
            return Ok(Some(self.exec_batch_save(user, args).await?));
        }
        if !is_single_upsert(operation) {
            return Ok(None);
        }
        let user = actor.require_author()?;
        let prov = build_provenance(user, args, "direct_write")?;
        Ok(Some(
            self.save_documents(std::slice::from_ref(args), &prov, |fields| {
                parse_single_upsert(operation, fields)
            })
            .await?,
        ))
    }

    async fn exec_save_branch(&self, actor: &Actor, args: &Value) -> Result<Value> {
        let path_id = required(args, "path_id")?;
        let scope = optional(args, "scope").unwrap_or("personal");
        let user = match scope {
            "canonical" => actor.require_author()?,
            "personal" => actor.require_user()?,
            _ => {
                return Err(Error::Invalid(
                    "scope must be 'personal' or 'canonical'".into(),
                ));
            }
        };
        let branch_id = optional(args, "branch_id")
            .or_else(|| optional(args, "id"))
            .ok_or_else(|| Error::Invalid("branch_id (or id) required".into()))?;
        let prov = build_provenance(user, args, "direct_write")?;
        self.store
            .save_branch(SaveBranchRequest {
                user,
                path_id,
                branch_id,
                fields: args,
                scope,
                expected_revision: expected_revision(args)?,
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
        let prov = build_provenance(user, args, "batch_write")?;
        self.save_documents(raw_items, &prov, |fields| {
            parse_batch_item(fields, default_col)
        })
        .await
    }

    async fn save_documents(
        &self,
        edits: &[Value],
        provenance: &RevisionProvenance,
        parse: impl Fn(&Value) -> Result<UpsertItem>,
    ) -> Result<Value> {
        let ids = edits
            .iter()
            .map(|edit| required(edit, "id"))
            .collect::<Result<Vec<_>>>()?;
        self.store
            .edit_documents(&ids, provenance, |current| {
                edits
                    .iter()
                    .zip(&ids)
                    .map(|(edit, id)| match current.remove(*id) {
                        Some(document) => parse(&edit_fields(document, edit)?),
                        None => parse(edit),
                    })
                    .collect()
            })
            .await
    }

    async fn execute_assessment(
        &self,
        actor: &Actor,
        operation: &str,
        args: &Value,
    ) -> Result<Option<Value>> {
        let is_assessment_op = matches!(
            operation,
            "start_assessment"
                | "start_review"
                | "get_attempt"
                | "list_attempts"
                | "record_answer"
                | "submit_assessment"
                | "evaluate_answer"
        );
        if !is_assessment_op {
            return Ok(None);
        }
        let user = actor.require_user()?;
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
            _ => unreachable!(),
        };
        Ok(Some(result))
    }

    async fn execute_learner(
        &self,
        actor: &Actor,
        operation: &str,
        args: Value,
    ) -> Result<Option<Value>> {
        let is_learner_op = matches!(
            operation,
            "record_activity"
                | "record_session"
                | "list_sessions"
                | "save_note"
                | "list_notes"
                | "correct_evidence"
                | "get_learner_profile"
        );
        if !is_learner_op {
            return Ok(None);
        }
        let user = actor.require_user()?;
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
            "record_session" => {
                let input = serde_json::from_value(args)
                    .map_err(|e| Error::Invalid(format!("invalid session: {e}")))?;
                store.session(user, input).await?
            }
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
                        optional(&args, "outcome").unwrap_or("correction"),
                        required(&args, "detail")?,
                        source,
                    )
                    .await?
            }
            "get_learner_profile" => store.profile(user, optional(&args, "target_id")).await?,
            _ => unreachable!(),
        };
        Ok(Some(result))
    }

    pub async fn execute(&self, actor: &Actor, operation: &str, args: Value) -> Result<Value> {
        self.execute_from(Client::Web, actor, operation, args).await
    }

    pub(crate) async fn execute_from(
        &self,
        client: Client,
        actor: &Actor,
        operation: &str,
        mut args: Value,
    ) -> Result<Value> {
        client.attribute(operation, &mut args);
        if let Some(res) = self.execute_public(actor, operation, &args).await? {
            return Ok(res);
        }
        if let Some(res) = self.execute_review(actor, operation, &args).await? {
            return Ok(res);
        }
        if let Some(res) = self.execute_authoring(actor, operation, &args).await? {
            return Ok(res);
        }
        if let Some(res) = self.execute_assessment(actor, operation, &args).await? {
            return Ok(res);
        }
        if let Some(res) = self.execute_learner(actor, operation, args).await? {
            return Ok(res);
        }
        Err(Error::Missing(format!("unknown operation {operation}")))
    }
}
