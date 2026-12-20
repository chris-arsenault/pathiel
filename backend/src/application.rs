use crate::{
    assessment::{EvaluationInput, ReviewAttemptInput},
    auth::{Actor, Role},
    content::{SaveBranchRequest, SearchPage, Store},
    deletion::{ADMIN_KINDS, AUTHOR_KINDS, DeleteItem},
    domain::*,
    error::{Error, Result},
    guide, instructional_design,
    uploads::Media,
    widget_compiler::{RUNTIME_V1, compile_widget},
};
use chrono::Utc;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use uuid::Uuid;

// One shared domain-native application boundary for Web HTTP, Lambda, and MCP at full parity.
#[derive(Clone)]
pub struct Application {
    pub store: Store,
    pub owner_subject: Option<String>,
    /// Where uploaded files go. A local server started without a media bucket has none.
    pub media: Option<Media>,
}

impl Application {
    pub fn new(store: Store, owner_subject: Option<String>) -> Self {
        let owner_subject = owner_subject
            .map(|s| s.trim().to_owned())
            .filter(|s| !s.is_empty());
        Self {
            store,
            owner_subject,
            media: None,
        }
    }

    pub fn with_media(mut self, media: Option<Media>) -> Self {
        self.media = media;
        self
    }

    pub async fn resolve_actor(&self, sub: &str) -> Result<Actor> {
        let is_owner = self.owner_subject.as_deref() == Some(sub);
        let role = if is_owner {
            Role::Admin
        } else if self.store.is_author(sub).await? {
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

fn question_request<T: DeserializeOwned>(args: &Value) -> Result<T> {
    serde_json::from_value(args.clone())
        .map_err(|e| Error::Invalid(format!("invalid question request: {e}")))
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

// Fixed membership and draw filters can identify the target of a single question.
fn hide_assessment_composition(result: &mut Value) {
    let content = &mut result["content"];
    if content["document"]["data"]["type"] != "assessment" {
        return;
    }
    if let Some(data) = content["document"]["data"].as_object_mut() {
        data.remove("draws");
        data.remove("questions");
    }
    let keep = |l: &Value| l["relation"] != "contains" && l["relation"] != "assesses";
    if let Some(list) = content["links"].as_array_mut() {
        list.retain(keep);
    }
    if let Some(Value::Array(list)) = result.get_mut("related") {
        list.retain(keep);
    }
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
        "lesson" => Content::Lesson {
            assessments: optional_typed(args, "assessments")?,
            instructional_design: optional_typed(args, "instructional_design")?,
        },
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

fn parse_widget_item(args: &Value) -> Result<UpsertItem> {
    let data = Content::Widget {
        runtime: optional(args, "runtime").unwrap_or(RUNTIME_V1).to_owned(),
        source: required(args, "source")?.to_owned(),
        props_schema: optional_typed(args, "props_schema")?,
        default_props: optional_typed(args, "default_props")?,
        fallback: optional(args, "fallback").unwrap_or("").to_owned(),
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
        sections: optional_typed(args, "sections")?,
        depth: optional(args, "depth").unwrap_or("").to_owned(),
    };
    build_upsert(args, data, None, extra_links)
}

fn parse_path_item(args: &Value) -> Result<UpsertItem> {
    let data = Content::Path {
        assessments: optional_typed(args, "assessments")?,
        goal: required(args, "goal")?.to_owned(),
        primary: optional_typed(args, "primary")?,
        branches: optional_typed(args, "branches")?,
        outcomes: optional_typed(args, "outcomes")?,
        exclusions: optional_typed(args, "exclusions")?,
        authoring_emphasis: optional_typed(args, "authoring_emphasis")?,
        department: optional(args, "department").unwrap_or("").trim().to_owned(),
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
        "widget" => parse_widget_item(item)?,
        other => return Err(Error::Invalid(format!("unknown item kind '{other}'"))),
    };
    if parsed.collection.is_none() {
        parsed.collection = default_collection.map(str::to_owned);
    }
    Ok(parsed)
}

fn parse_deletions(actor: &Actor, operation: &str, args: &Value) -> Result<Vec<DeleteItem>> {
    let items: Vec<DeleteItem> = if operation == "batch_delete" {
        serde_json::from_value(required_field(args, "items")?)
            .map_err(|e| Error::Invalid(format!("invalid deletion items: {e}")))?
    } else {
        let kind = operation
            .strip_prefix("delete_")
            .filter(|k| AUTHOR_KINDS.contains(k) || ADMIN_KINDS.contains(k))
            .ok_or_else(|| Error::Invalid("unknown deletion operation".into()))?;
        vec![DeleteItem {
            kind: kind.into(),
            id: required(args, "id")?.to_owned(),
            expected_revision: expected_revision(args)?,
        }]
    };
    if !actor.is_admin()
        && items
            .iter()
            .any(|item| ADMIN_KINDS.contains(&item.kind.as_str()))
    {
        return Err(Error::Forbidden(
            "admin role required to delete paths, topics or lessons".into(),
        ));
    }
    Ok(items)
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
            | "save_widget"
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
        "save_widget" => parse_widget_item(args),
        _ => Err(Error::Missing(format!("unknown operation {operation}"))),
    }
}

fn check_widget_source(args: &Value) -> Result<Value> {
    let runtime = optional(args, "runtime").unwrap_or(RUNTIME_V1);
    let source = required(args, "source")?;
    match compile_widget(runtime, source) {
        Ok(compiled) => Ok(json!({
            "ok": true,
            "runtime": compiled.runtime,
            "build_hash": compiled.build_hash,
            "byte_size": compiled.byte_size,
            "imports": compiled.imports,
            "diagnostics": compiled.diagnostics
        })),
        Err(Error::WidgetCompile {
            summary,
            diagnostics,
        }) => Ok(json!({
            "ok": false,
            "runtime": runtime,
            "error": summary,
            "diagnostics": diagnostics
        })),
        Err(err) => Err(err),
    }
}

impl Application {
    async fn execute_guidance(
        &self,
        actor: &Actor,
        operation: &str,
        args: &Value,
    ) -> Result<Option<Value>> {
        let result = match operation {
            "guide" => {
                let topic = optional(args, "topic").map(str::trim);
                if let Some(scope) = topic.filter(|s| GUIDANCE_SCOPES.contains(s)) {
                    self.store
                        .guidance(scope, optional_typed(args, "revision")?, actor.can_author())
                        .await?
                } else {
                    guide::guide(topic)?
                }
            }
            "save_guidance" => {
                let user = actor.require_author()?;
                let edit = serde_json::from_value(args.clone())
                    .map_err(|e| Error::Invalid(format!("invalid guidance edit: {e}")))?;
                self.store.save_guidance(user, edit).await?
            }
            "list_outdated_items" => {
                actor.require_author()?;
                self.store
                    .outdated_items(required(args, "scope")?, optional_typed(args, "offset")?)
                    .await?
            }
            _ => return Ok(None),
        };
        Ok(Some(result))
    }

    async fn read_item(&self, actor: &Actor, operation: &str, args: &Value) -> Result<Value> {
        let id = required(args, "id")?;
        let mut result = if operation == "get_path" {
            self.store
                .path(actor.user_id(), id, actor.can_author())
                .await?
        } else {
            self.store
                .read(
                    actor.user_id(),
                    id,
                    args["include_personal"].as_bool().unwrap_or(false),
                    actor.can_author(),
                )
                .await?
        };
        if !actor.can_author() && operation == "read" {
            hide_assessment_composition(&mut result);
        }
        if actor.can_author() {
            let links = self.store.guidance_backlinks(id).await?;
            let item = if operation == "get_path" {
                &mut result
            } else {
                &mut result["content"]
            };
            item["guidance_backlinks"] = json!(links);
        }
        Ok(result)
    }

    async fn execute_public(
        &self,
        actor: &Actor,
        operation: &str,
        args: &Value,
    ) -> Result<Option<Value>> {
        let result = match operation {
            "orient" => self.store.orient(actor).await?,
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
            "read" | "get_path" => self.read_item(actor, operation, args).await?,
            "get_instruction" => {
                let ids: Vec<String> = optional_typed(args, "item_ids")?;
                self.store.instruction(actor.user_id(), &ids).await?
            }
            "get_widget_build" => {
                self.store
                    .get_widget_build(required(args, "id")?, optional_i32(args, "revision"))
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

    async fn execute_question_review(
        &self,
        actor: &Actor,
        operation: &str,
        args: &Value,
    ) -> Result<Option<Value>> {
        let result = match operation {
            "read_questions" => {
                actor.require_author()?;
                self.store.read_questions(question_request(args)?).await?
            }
            "get_question_reviews" => {
                actor.require_author()?;
                self.store
                    .get_question_reviews(question_request(args)?)
                    .await?
            }
            "submit_question_review" => {
                let user = actor.require_author()?;
                self.store
                    .submit_question_review(user, question_request(args)?)
                    .await?
            }
            _ => return Ok(None),
        };
        Ok(Some(result))
    }

    /// Hand an author an address to upload one file to, and the address readers will see it at.
    fn create_upload(&self, actor: &Actor, args: &Value) -> Result<Value> {
        let user = actor.require_author()?;
        let media = self.media.as_ref().ok_or(Error::UploadsUnavailable)?;
        let made = media.create_upload(args, &Uuid::new_v4().simple().to_string(), Utc::now())?;
        tracing::info!(author = user, url = %made["url"], bytes = %made["bytes"], "upload address issued");
        Ok(made)
    }

    async fn execute_authoring(
        &self,
        actor: &Actor,
        operation: &str,
        args: &Value,
    ) -> Result<Option<Value>> {
        if operation == "create_upload" {
            return Ok(Some(self.create_upload(actor, args)?));
        }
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
        if operation == "check_widget" {
            actor.require_author()?;
            return Ok(Some(check_widget_source(args)?));
        }
        if operation == "batch_delete" || operation.starts_with("delete_") {
            let user = actor.require_author()?;
            let items = parse_deletions(actor, operation, args)?;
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
                    .map(|(edit, id)| {
                        let before = current.remove(*id);
                        let had_design = before
                            .as_ref()
                            .is_some_and(|doc| !doc["data"]["instructional_design"].is_null());
                        let existed = before.is_some();
                        let item = match before {
                            Some(document) => parse(&edit_fields(document, edit)?)?,
                            None => parse(edit)?,
                        };
                        instructional_design::require(&item.document, existed, had_design)?;
                        Ok(item)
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
        if let Some(res) = self.execute_guidance(actor, operation, &args).await? {
            return Ok(res);
        }
        if let Some(res) = self.execute_public(actor, operation, &args).await? {
            return Ok(res);
        }
        if let Some(res) = self
            .execute_question_review(actor, operation, &args)
            .await?
        {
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
