//! Stateless Streamable HTTP JSON-RPC 2.0 MCP handler over the shared domain-native Application boundary.
//! Operates at full parity with the web workspace: direct domain authoring, single-item and bulk writes,
//! JIT orientation/guidance, and structured error recovery.

use crate::{
    application::{Application, Client},
    auth::Actor,
    deletion::{ADMIN_KINDS, AUTHOR_KINDS},
    domain::GUIDANCE_SCOPES,
};
use serde_json::{Value, json};

pub const MCP_PROTOCOL_VERSION: &str = "2025-06-18";

#[derive(Debug, Clone, PartialEq)]
pub enum McpHttpReply {
    Accepted,
    Json(Value),
}

fn schema(properties: Value, required: &[&str]) -> Value {
    json!({
        "type": "object",
        "properties": properties,
        "required": required,
        "additionalProperties": false
    })
}

fn string() -> Value {
    json!({ "type": "string" })
}

fn string_array() -> Value {
    json!({ "type": "array", "items": string() })
}

fn object() -> Value {
    json!({ "type": "object" })
}

fn tool(
    name: &str,
    description: &str,
    properties: Value,
    required: &[&str],
    read_only: bool,
) -> Value {
    json!({
        "name": name,
        "description": description,
        "inputSchema": schema(properties, required),
        "annotations": {
            "readOnlyHint": read_only,
            "destructiveHint": DELETE_TOOLS.contains(&name),
            "openWorldHint": false
        }
    })
}

fn sections_schema() -> Value {
    let material = schema(
        json!({
            "item_id": string(),
            "role": {"type":"string", "enum":["instruction","prerequisite","reference","extension"]},
            "required": {"type":"boolean", "description":"Extensions are always supplementary."},
            "objective_ids": string_array(),
            "lesson_id": {"type":"string", "description":"Limit to a guided lesson in this section."}
        }),
        &["item_id", "role", "required"],
    );
    json!({"type":"array", "description":"In study order. Materials inherit objectives unless narrowed by ID.",
        "items":schema(json!({
            "id":string(), "title":string(), "description":string(),
            "objective_ids":string_array(),
            "prerequisites":{"type":"array","items":string(),"description":"Advisory section IDs in this topic."},
            "materials":{"type":"array","items":material},
            "assessments":string_array()
        }), &["id","title"])})
}

fn source_schema() -> Value {
    schema(
        json!({
            "kind": {
                "type": "string",
                "enum": ["tutor_observation", "self_report", "tutor_evaluation", "self_assessment"]
            },
            "provider": string(),
            "reference": string(),
            "excerpt": string()
        }),
        &["kind"],
    )
}

fn links_schema(source: &str) -> Value {
    let mut relations = vec![
        "prerequisite",
        "related",
        "extension",
        "reference",
        "progression",
    ];
    match source {
        "knowledge" => relations.extend(["teaches", "demonstrates", "part_of"]),
        "resource" => relations.push("covers"),
        _ => {}
    }
    let mut fields = json!({"target_id":string(),"relation":{"type":"string","enum":relations}});
    if source == "resource" {
        fields["locator"] = json!({"type":"string","description":"Chapter, section, pages or timestamp. Required for covers unless start_seconds is given."});
        fields["explanation"] = string();
        fields["start_seconds"] = json!({"type":"integer","minimum":0});
        fields["end_seconds"] = json!({"type":"integer","minimum":1});
    }
    json!({"type":"array","items":schema(fields,&["target_id","relation"])})
}

/// A lesson's design: its premise and one teaching intention per taught concept.
fn instructional_design_schema() -> Value {
    use crate::instructional_design::{PREMISE, QUESTIONS};
    let mut answers = serde_json::Map::new();
    answers.insert(
        "concept_id".into(),
        json!({"type":"string","description":"A concept this lesson teaches."}),
    );
    for (field, question) in QUESTIONS {
        answers.insert(
            (*field).into(),
            json!({"type":"string","description":question}),
        );
    }
    let required: Vec<&str> = answers.keys().map(String::as_str).collect();
    let intention = schema(Value::Object(answers.clone()), &required);
    let mut design = schema(
        json!({
            "premise": {"type":"string","description":PREMISE},
            "concepts": {"type":"array","items":intention}
        }),
        &["premise", "concepts"],
    );
    design["description"] = json!(
        "Lessons only, read by authors only. Send the whole design when changing it. See guide(topic='instructional_design')."
    );
    design
}

fn note_entry_array_schema() -> Value {
    json!({
        "type": "array",
        "items": schema(
            json!({
                "target_id": string(),
                "title": string(),
                "body": string()
            }),
            &["title"],
        )
    })
}

fn difficulty_schema() -> Value {
    json!({"type":["string","null"],"enum":["foundational","intermediate","advanced","expert",null]})
}

fn draws_schema() -> Value {
    json!({"type":"array","items":schema(json!({
        "count":{"type":"integer","minimum":1},
        "tags":string_array(),
        "difficulty":difficulty_schema(),
        "target_id":string(),
        "objective_id":string(),
        "dimension":{"type":"string","enum":["recognition","recall","explanation","application","derivation","implementation"]},
        "question_ids":string_array(),
        "selection":{"type":"string","enum":["random","review"]}
    }), &["count"])})
}

fn orientation_and_reading_tools() -> Vec<Value> {
    vec![
        tool(
            "orient",
            "Skip this tool for blind question review. Get north_star_revision, guidance_scopes with revisions and workspace context: active learning paths with their next topic and connections to other paths, recent sessions, review gaps, pending rubric evaluations, and open notes/questions/gotchas. Call get_path for outcomes and exclusions before reviewing a path.",
            json!({}),
            &[],
            true,
        ),
        tool(
            "guide",
            "Read north_star or any item kind for body, exemplars and revision. Omit revision for current guidance. Also provides workflow documentation. Omit topic for index, or pass: overview, authoring, curriculum, assessments, blind_review, evidence, instructional_design, links_and_markdown, widgets, widget_sdk. For blind review, call this first with topic='blind_review'.",
            json!({ "topic": string(), "revision":{"type":"integer","minimum":1} }),
            &[],
            true,
        ),
        tool(
            "search",
            "Browse published material. Authors can use kind='question' with collection, tag, difficulty and offset to list up to 200 questions with attributes and no answer keys.",
            json!({ "query": string(), "kind": string(), "tag": string(), "difficulty":difficulty_schema(), "collection": string(), "offset": {"type":"integer","minimum":0} }),
            &[],
            true,
        ),
        tool(
            "read",
            "Read published material and links without answer keys. Authors also see guidance_backlinks for exemplars and a lesson's instructional_design. Set include_personal for learner context, provenance and related material.",
            json!({ "id": string(), "include_personal": { "type": "boolean" } }),
            &["id"],
            true,
        ),
        tool(
            "get_path",
            "Check a path's outcomes, exclusions and authoring_emphasis before proposing changes. Read its primary route, canonical and personal branches, topic summaries, activity, understanding state and connections to other paths.",
            json!({ "id": string() }),
            &["id"],
            true,
        ),
        tool(
            "get_instruction",
            "Resolve item IDs to concept_links in both directions, practice assessment IDs, current instructional sections, materials, assessment scopes and personal study and evidence. For question targets match item_id to the topic and objective_id within its sections.",
            json!({"item_ids": string_array()}),
            &["item_ids"],
            true,
        ),
        tool(
            "get_widget_build",
            "Read a published widget's compiled ESM build, runtime version, props defaults, and fallback Markdown.",
            json!({ "id": string(), "revision": { "type": "integer", "minimum": 1, "maximum": i32::MAX } }),
            &["id"],
            true,
        ),
    ]
}

fn authoring_tools() -> Vec<Value> {
    let revision = json!({"type":["integer","null"], "minimum":1, "maximum":i32::MAX});
    vec![
        tool(
            "save_guidance",
            "Author only. Read north_star and the target scope first. Edit Markdown or replace exemplar IDs. Type sections are ## Purpose, ## Shape, ## Done when, ## Anti-patterns. No content changes.",
            json!({"scope":{"type":"string","enum":GUIDANCE_SCOPES},"body":string(),"exemplars":string_array(),"expected_revision":revision}),
            &["scope"],
            false,
        ),
        tool(
            "list_outdated_items",
            "Author only. List current items saved under older guidance for north_star or one kind. Omits items from before tracking. Page by 200 using offset.",
            json!({"scope":{"type":"string","enum":GUIDANCE_SCOPES},"offset":{"type":"integer","minimum":0}}),
            &["scope"],
            true,
        ),
        tool(
            "read_questions",
            "Read published questions without creating an attempt. Pass question_ids in order, or collection with optional target_id and offset (100 per page). Set include_answers=true to inspect keys, explanations and targets. For blind review, first follow guide(topic='blind_review'). Start with include_choices=false and keep answers hidden until independent findings for the entire bank are recorded.",
            json!({
                "question_ids":{"type":"array","items":string(),"minItems":1,"maxItems":100,"uniqueItems":true},
                "collection":string(), "target_id":string(), "offset":{"type":"integer","minimum":0},
                "include_answers":{"type":"boolean","default":false},
                "include_choices":{"type":"boolean","default":true}
            }),
            &[],
            true,
        ),
        tool(
            "submit_question_review",
            "Share a completed review with future authors. Supply one finding per question at the revision reviewed, optional batch notes and an optional reviewer label. For blind reviews finish independent analysis and key comparisons first. Leaves questions and learner history unchanged.",
            json!({
                "reviewer":string(), "notes":string(),
                "items":{"type":"array","minItems":1,"items":schema(json!({
                    "question_id":string(),
                    "revision":{"type":"integer","minimum":1,"maximum":i32::MAX},
                    "disposition":{"type":"string","enum":["accept","revise","reject"]},
                    "notes":{"type":"string","minLength":1}
                }), &["question_id","revision","disposition","notes"])}
            }),
            &["items"],
            false,
        ),
        tool(
            "get_question_reviews",
            "Read shared author feedback before writing or revising questions. May reveal answers. For blind review wait until independent analysis and key comparisons are complete. Filters intersect and include earlier revisions. Returns matching findings grouped by review, newest first. Advance offset by limit (default 100 findings) until a short page.",
            json!({
                "review_id":{"type":"string","format":"uuid"},
                "question_ids":{"type":"array","items":string(),"minItems":1},
                "collection":string(), "target_id":string(),
                "limit":{"type":"integer","minimum":1,"maximum":100,"default":100},
                "offset":{"type":"integer","minimum":0}
            }),
            &[],
            true,
        ),
        tool(
            "save_knowledge",
            "Read guide for north_star and the item kind (lesson, concept, term, article or worked_example) first. Create with id, kind and title. Use links to concepts with teaches for lessons, demonstrates for worked examples, part_of for constituent concepts and prerequisite for assumed knowledge. Lessons accept assessments. A new lesson needs instructional_design, written before its body, with a teaching intention for each concept it teaches: read guide(topic='instructional_design'). To edit existing knowledge, send id and only changed fields.",
            json!({
                "id": string(),
                "kind": { "type": "string", "enum": ["lesson", "concept", "term", "article", "worked_example"] },
                "title": string(),
                "summary": string(),
                "body": string(),
                "tags": string_array(),
                "aliases": string_array(),
                "assessments": string_array(),
                "instructional_design": instructional_design_schema(),
                "links": links_schema("knowledge"),
                "collection": string(),
                "expected_revision": revision
            }),
            &["id"],
            false,
        ),
        tool(
            "save_widget",
            "Read guide for north_star and widget first. Create a reusable interactive React/TypeScript widget with id, title and source (runtime defaults to v1). Compiles and validates before committing so failed builds never break the published revision. To edit, send id and only changed fields.",
            json!({
                "id": string(),
                "title": string(),
                "summary": string(),
                "body": string(),
                "runtime": { "type": "string", "enum": ["v1"] },
                "source": string(),
                "props_schema": { "type": ["object", "null"] },
                "default_props": { "type": ["object", "null"] },
                "fallback": string(),
                "tags": string_array(),
                "links": links_schema(""),
                "collection": string(),
                "expected_revision": revision
            }),
            &["id"],
            false,
        ),
        tool(
            "check_widget",
            "Compile and validate widget TypeScript/React source against the pinned runtime without saving. Returns structured compile diagnostics, imports, and bundle size.",
            json!({
                "source": string(),
                "runtime": { "type": "string", "enum": ["v1"] }
            }),
            &["source"],
            true,
        ),
        tool(
            "create_upload",
            "Author only. Get an address to upload one image or other larger file (up to 100 MiB) and the public address to link it by. Then PUT the file's bytes to upload.url with upload.headers within 15 minutes; the body must be exactly bytes long. The file is public once the PUT succeeds. Put an image in Markdown as ![description](url). See 'uploads' in guide(topic='links_and_markdown').",
            json!({
                "filename": string(),
                "content_type": { "type": "string", "enum": crate::uploads::content_types() },
                "bytes": { "type": "integer", "minimum": 1, "maximum": crate::uploads::MAX_BYTES }
            }),
            &["filename", "content_type", "bytes"],
            false,
        ),
        tool(
            "save_resource",
            "Read guide for north_star and resource first. Create an external resource with id, title, url and resource_type. For each covers link to a concept supply locator or start_seconds and optional end_seconds and explanation. To edit, send id and changed fields.",
            json!({
                "id": string(),
                "title": string(),
                "url": string(),
                "resource_type": string(),
                "authors": string_array(),
                "publication": string(),
                "summary": string(),
                "body": string(),
                "tags": string_array(),
                "links": links_schema("resource"),
                "collection": string(),
                "expected_revision": revision
            }),
            &["id"],
            false,
        ),
        tool(
            "save_topic",
            "Read guide for north_star and topic first. Create a topic with id and title. To edit, send id and changed fields. Supplied lists replace those lists.",
            json!({
                "id": string(),
                "title": string(),
                "summary": string(),
                "body": string(),
                "depth": string(),
                "objectives": { "type": "array", "items": schema(json!({ "id": string(), "text": string(), "concept_ids":string_array() }), &["id", "text"]) },
                "sections": sections_schema(),
                "materials": string_array(),
                "resources": {
                    "type": "array",
                    "items": schema(
                        json!({
                            "resource_id": string(),
                            "purpose": string(),
                            "core": { "type": "boolean" },
                            "locator": string(),
                            "start_seconds": { "type": "integer" },
                            "end_seconds": { "type": "integer" }
                        }),
                        &["resource_id", "purpose"],
                    )
                },
                "assessments": string_array(),
                "prerequisites": string_array(),
                "tags": string_array(),
                "links": links_schema(""),
                "collection": string(),
                "expected_revision": revision
            }),
            &["id"],
            false,
        ),
        tool(
            "save_path",
            "Read guide for north_star and path first. Create a path with id, title, goal and primary topic sequence. Set outcomes and exclusions to define scope. Use links to other paths to group them: prerequisite for a path to take first, progression for the next one, related for a companion. To edit, send id and changed fields. Lists replace the whole list.",
            json!({
                "id": string(),
                "title": string(),
                "summary": string(),
                "goal": string(),
                "department": { "type": "string", "description": "Name the path is listed under, such as Music. Paths that belong together share it. At most 60 characters on one line; empty clears it." },
                "authoring_emphasis": string(),
                "body": string(),
                "assessments": string_array(),
                "primary": string_array(),
                "branches": { "type": "array", "items": object() },
                "outcomes": { "type": "array", "items": schema(json!({ "id": string(), "text": string() }), &["id", "text"]) },
                "exclusions": { "type": "array", "items": schema(json!({
                    "id": string(),
                    "title": string(),
                    "reason": { "type": "string", "description": "Why this falls outside the learning outcomes." },
                    "near": { "type": ["string","null"], "description": "Optional topic ID on the primary route or a canonical branch." },
                    "pointers": { "type": "array", "items": string(), "description": "Optional resource IDs for further reading." }
                }), &["id", "title", "reason"]) },
                "tags": string_array(),
                "links": links_schema(""),
                "collection": string(),
                "expected_revision": revision
            }),
            &["id"],
            false,
        ),
        tool(
            "save_branch",
            "For canonical branches, read guide for north_star and path first. Edit a branch by path_id and branch_id. New branches need title and topics. Scope defaults to personal. Use canonical for a shared branch.",
            json!({
                "path_id": string(),
                "scope": { "type": "string", "enum": ["personal", "canonical"] },
                "branch_id": string(),
                "title": string(),
                "description": string(),
                "from_topic": {"type":["string","null"]},
                "rejoin_topic": {"type":["string","null"]},
                "topics": string_array(),
                "expected_revision": revision
            }),
            &["path_id", "branch_id"],
            false,
        ),
        tool(
            "save_question",
            "Read guide for north_star and question, then consult get_question_reviews. Create with id, title, prompt, question_kind, answer and targets. Patch by id with only changed fields such as tags or difficulty. Null clears difficulty. Hidden keys are preserved.",
            json!({
                "id": string(),
                "title": string(),
                "prompt": string(),
                "difficulty":difficulty_schema(),
                "summary": string(),
                "question_kind": {
                    "type": "string",
                    "enum": ["single_choice", "multiple_choice", "short_answer", "mathematical", "scenario", "explanation", "practical"]
                },
                "choices": { "type": "array", "items": schema(json!({ "id": string(), "text": string() }), &["id", "text"]) },
                "answer": object(),
                "explanation": string(),
                "targets": {
                    "type": "array",
                    "items": schema(
                        json!({
                            "item_id": string(),
                            "objective_id": string(),
                            "dimension": {
                                "type": "string",
                                "enum": ["recognition", "recall", "explanation", "application", "derivation", "implementation"]
                            }
                        }),
                        &["item_id", "dimension"],
                    )
                },
                "tags": string_array(),
                "links": links_schema(""),
                "collection": string(),
                "expected_revision": revision
            }),
            &["id"],
            false,
        ),
        tool(
            "save_assessment",
            "Read guide for north_star and assessment first. Create with id, title, mode and fixed questions and/or draws. Each draw samples the collection or question_ids with all filters. Shuffle mixes the final order. Patch by id with only changed fields.",
            json!({
                "id": string(),
                "title": string(),
                "summary": string(),
                "body": string(),
                "mode": { "type": "string", "enum": ["diagnostic", "practice", "quiz", "test", "review"] },
                "questions": string_array(),
                "draws":draws_schema(),
                "shuffle":{"type":"boolean"},
                "tags": string_array(),
                "links": links_schema(""),
                "collection": string(),
                "expected_revision": revision
            }),
            &["id"],
            false,
        ),
        tool(
            "batch_save",
            "Read guide for north_star and each item kind first. For questions consult get_question_reviews first. Atomically save linked items. Patch with id and changed fields such as difficulty, tags, draws or shuffle. Supplied lists replace whole lists. For new items include kind and required creation fields from guide(topic='authoring').",
            json!({
                "items": { "type": "array", "items": object() },
                "collection": string()
            }),
            &["items"],
            false,
        ),
    ]
}

const DELETE_TOOLS: &[&str] = &[
    "delete_question",
    "delete_assessment",
    "delete_widget",
    "delete_path",
    "delete_topic",
    "delete_lesson",
    "batch_delete",
    "delete_question_bank",
];

fn deletion_tools(admin: bool) -> Vec<Value> {
    let mut kinds = AUTHOR_KINDS.to_vec();
    if admin {
        kinds.extend_from_slice(ADMIN_KINDS);
    }
    let revision = json!({"type":"integer", "minimum":1, "maximum":i32::MAX});
    let single = json!({
        "id": string(), "expected_revision": revision
    });
    let item = schema(
        json!({
            "id": string(), "expected_revision": revision,
            "kind": {"enum":kinds, "type":"string"}
        }),
        &["id", "kind"],
    );
    let mut tools = kinds.iter().map(|kind| {
        let description = match *kind {
            "question" => "Withdraw a question from publication and review, preserving pinned attempts. Remove published references first.",
            "assessment" => "Withdraw an assessment after unlinking it from paths, topics, sections and lessons. Its questions remain available unless separately deleted.",
            "widget" => "Withdraw a widget from publication while preserving revision history. Remove published embeds and links first.",
            "path" => "Admin only. Withdraw one path. Topics, lessons, assessments and learner history remain.",
            "topic" => "Admin only. Withdraw one topic. Lessons and assessments remain. Remove incoming references first or use batch_delete.",
            "lesson" => "Admin only. Withdraw one lesson. Assessments and learner history remain. Remove incoming references first or use batch_delete.",
            _ => unreachable!("unsupported deletion kind"),
        };
        tool(&format!("delete_{kind}"), description, single.clone(), &["id"], false)
    }).collect::<Vec<_>>();
    tools.extend([
        tool(
            "delete_question_bank",
            "Withdraw ALL questions and assessments in one exact collection and remove them from its path, topic, section and lesson assessment lists. Other published references block the entire change. Keeps learner history.",
            json!({"collection":string()}),
            &["collection"],
            false,
        ),
        tool(
            "batch_delete",
            "Atomically withdraw only the specified items. References from other published items block the batch. Historical attempts remain available.",
            json!({
                "items": {"type":"array", "minItems":1, "items":item}
            }),
            &["items"],
            false,
        ),
    ]);
    tools
}

fn assessment_tools() -> Vec<Value> {
    vec![
        tool(
            "start_assessment",
            "Start a revision-pinned assessment attempt.",
            json!({ "id": string() }),
            &["id"],
            false,
        ),
        tool(
            "start_review",
            "Start a learner review attempt from explicit question_ids, target_ids or active review gaps. For blind question validation use guide(topic='blind_review') instead.",
            json!({
                "title": string(),
                "target_ids": string_array(),
                "question_ids": string_array(),
                "limit": { "type": "integer", "minimum": 1, "maximum": 20 }
            }),
            &[],
            false,
        ),
        tool(
            "get_attempt",
            "Read an assessment attempt and permitted feedback; answer keys stay redacted until submission (or after response in practice/review).",
            json!({ "attempt_id": string() }),
            &["attempt_id"],
            true,
        ),
        tool(
            "list_attempts",
            "List recent assessment attempts.",
            json!({}),
            &[],
            true,
        ),
        tool(
            "record_answer",
            "Persist the learner's actual answer to a question in an active attempt; never invent the learner's answer.",
            json!({ "attempt_id": string(), "question_id": string(), "answer": {} }),
            &["attempt_id", "question_id", "answer"],
            false,
        ),
        tool(
            "submit_assessment",
            "Finalize an attempt, run deterministic grading, and reveal permitted answer keys.",
            json!({ "attempt_id": string() }),
            &["attempt_id"],
            false,
        ),
        tool(
            "evaluate_answer",
            "Grade a submitted rubric answer with score 0..1 and feedback. For learner self-grading set source.kind=self_assessment.",
            json!({
                "attempt_id": string(),
                "question_id": string(),
                "evaluation": schema(
                    json!({
                        "score": { "type": "number", "minimum": 0, "maximum": 1 },
                        "feedback": string(),
                        "criterion_results": { "type": "array", "items": object() },
                        "source": source_schema()
                    }),
                    &["score", "feedback"],
                )
            }),
            &["attempt_id", "question_id", "evaluation"],
            false,
        ),
    ]
}

fn learner_memory_tools() -> Vec<Value> {
    vec![
        tool(
            "record_activity",
            "Record study activity (opened, completed, skipped, bookmarked) on a topic or knowledge item. Activity is separate from mastery.",
            json!({
                "id": string(),
                "event": { "type": "string", "enum": ["opened", "completed", "skipped", "bookmarked"] },
                "path_id": string()
            }),
            &["id", "event"],
            false,
        ),
        tool(
            "record_session",
            "Save a session by title with optional notes and observations. Each evidence entry needs only target_id and detail. Add outcome for difficulty or success.",
            json!({
                "title": string(),
                "summary": string(),
                "source": source_schema(),
                "idempotency_key": string(),
                "notes": note_entry_array_schema(),
                "gotchas": note_entry_array_schema(),
                "open_questions": note_entry_array_schema(),
                "recommendations": note_entry_array_schema(),
                "evidence": {
                    "type": "array",
                    "items": schema(
                        json!({
                            "target_id": string(),
                            "objective_id": string(),
                            "outcome": {
                                "type": "string",
                                "enum": ["familiar", "success", "difficulty", "correction"]
                            },
                            "dimension": {
                                "type": "string",
                                "enum": ["recognition", "recall", "explanation", "application", "derivation", "implementation"]
                            },
                            "detail": string()
                        }),
                        &["target_id", "detail"],
                    )
                }
            }),
            &["title"],
            false,
        ),
        tool(
            "list_sessions",
            "List recent tutoring and study sessions with recorded notes and evidence for cross-assistant continuity.",
            json!({ "limit": { "type": "integer", "minimum": 1, "maximum": 100 } }),
            &[],
            true,
        ),
        tool(
            "save_note",
            "Create a new note, gotcha, open question, or recommendation (omit id), or update/resolve an existing one (pass id).",
            json!({
                "id": string(),
                "target_id": string(),
                "kind": { "type": "string", "enum": ["note", "gotcha", "question", "recommendation"] },
                "title": string(),
                "body": string(),
                "status": { "type": "string", "enum": ["open", "resolved", "dismissed"] },
                "source": source_schema()
            }),
            &[],
            false,
        ),
        tool(
            "list_notes",
            "List personal notes, gotchas, open questions, and recommendations with optional target_id, kind, and status filters.",
            json!({
                "target_id": string(),
                "kind": { "type": "string", "enum": ["note", "gotcha", "question", "recommendation"] },
                "status": { "type": "string", "enum": ["open", "resolved", "dismissed"] }
            }),
            &[],
            true,
        ),
        tool(
            "correct_evidence",
            "Correct an observation by ID and detail. Optionally supply the new outcome.",
            json!({
                "supersedes_id": string(),
                "outcome": {
                    "type": "string",
                    "enum": ["familiar", "success", "difficulty", "correction"]
                },
                "detail": string(),
                "source": source_schema()
            }),
            &["supersedes_id", "detail"],
            false,
        ),
        tool(
            "get_learner_profile",
            "Retrieve evidence history, activity, and conservative understanding summaries (optionally scoped to target_id).",
            json!({ "target_id": string() }),
            &[],
            true,
        ),
    ]
}

pub fn tools() -> Vec<Value> {
    catalog(true)
}

fn catalog(admin: bool) -> Vec<Value> {
    let mut all = orientation_and_reading_tools();
    all.extend(authoring_tools());
    all.extend(deletion_tools(admin));
    all.extend(assessment_tools());
    all.extend(learner_memory_tools());
    all
}

fn rpc_error(id: Value, code: i32, message: &str) -> McpHttpReply {
    McpHttpReply::Json(json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": code, "message": message }
    }))
}

fn initialize_result(params: &Value) -> Value {
    let requested = params["protocolVersion"]
        .as_str()
        .unwrap_or(MCP_PROTOCOL_VERSION);
    let version = if matches!(requested, "2025-03-26" | "2025-06-18" | "2025-11-25") {
        requested
    } else {
        MCP_PROTOCOL_VERSION
    };
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": { "listChanged": false } },
        "serverInfo": { "name": "pathiel", "version": env!("CARGO_PKG_VERSION") },
        "instructions": format!("Pathiel is the learner's persistent knowledge library and understanding store. For a blind review of questions or a question bank, call guide(topic='blind_review') first and follow it instead of orient(). Otherwise start with orient() for live workspace context and call guide(topic) on demand for authoring, curriculum, assessment, or evidence contracts. Before proposing path changes, check get_path for outcomes and exclusions. Before writing or revising questions, consult get_question_reviews for the relevant topics and question IDs. Edit by ID with only changed fields. Supplied lists replace whole lists. Revision guards are optional. Record only observed learner performance. {}", crate::guide::AUTHORING_ORDER)
    })
}

const AUTHOR_ONLY_TOOLS: &[&str] = &[
    "save_guidance",
    "list_outdated_items",
    "submit_question_review",
    "get_question_reviews",
    "read_questions",
    "save_knowledge",
    "save_widget",
    "check_widget",
    "create_upload",
    "save_resource",
    "save_topic",
    "save_path",
    "save_question",
    "save_assessment",
    "batch_save",
];

fn tools_for_actor(actor: &Actor) -> Vec<Value> {
    if actor.can_author() {
        return catalog(actor.is_admin());
    }
    catalog(false)
        .into_iter()
        .filter(|t| {
            t["name"].as_str().is_none_or(|name| {
                !AUTHOR_ONLY_TOOLS.contains(&name) && !DELETE_TOOLS.contains(&name)
            })
        })
        .collect()
}

async fn handle_tool_call(
    app: &Application,
    actor: &Actor,
    id: Value,
    params: &Value,
) -> McpHttpReply {
    let name = params["name"].as_str().unwrap_or("");
    if !tools().iter().any(|t| t["name"] == name) {
        return rpc_error(id, -32602, "Unknown tool");
    }
    let arguments = params
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let result = match app
        .execute_from(Client::Tutor, actor, name, arguments)
        .await
    {
        Ok(value) => json!({
            "content": [{ "type": "text", "text": value.to_string() }],
            "structuredContent": { "result": value },
            "isError": false
        }),
        Err(err) => {
            let recovery = err.recovery_payload();
            json!({
                "content": [{ "type": "text", "text": recovery.to_string() }],
                "structuredContent": recovery,
                "isError": true
            })
        }
    };
    McpHttpReply::Json(json!({ "jsonrpc": "2.0", "id": id, "result": result }))
}

pub async fn handle_request(app: &Application, actor: &Actor, request: Value) -> McpHttpReply {
    let id = request.get("id").cloned();
    let method = request.get("method").and_then(Value::as_str).unwrap_or("");
    let params = request.get("params").cloned().unwrap_or_else(|| json!({}));

    if request.get("jsonrpc") != Some(&json!("2.0")) || method.is_empty() {
        return rpc_error(id.unwrap_or(Value::Null), -32600, "Invalid request");
    }
    let Some(id) = id else {
        return McpHttpReply::Accepted;
    };

    match method {
        "initialize" => McpHttpReply::Json(
            json!({ "jsonrpc": "2.0", "id": id, "result": initialize_result(&params) }),
        ),
        "ping" => McpHttpReply::Json(json!({ "jsonrpc": "2.0", "id": id, "result": {} })),
        "tools/list" => McpHttpReply::Json(
            json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": tools_for_actor(actor) } }),
        ),
        "tools/call" => handle_tool_call(app, actor, id, &params).await,
        _ => rpc_error(id, -32601, "Method not found"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::Role;

    #[test]
    fn authoring_tools_do_not_require_manual_bookkeeping() {
        let list = tools_for_actor(&Actor::authenticated("owner", Role::Admin));
        let input = |name: &str| &list.iter().find(|t| t["name"] == name).unwrap()["inputSchema"];
        for name in AUTHOR_ONLY_TOOLS.iter().chain(DELETE_TOOLS) {
            let schema = input(name);
            for field in ["provider", "rationale", "citations"] {
                assert!(schema["properties"].get(field).is_none());
            }
            assert!(
                !schema["required"]
                    .as_array()
                    .unwrap()
                    .contains(&json!("expected_revision"))
            );
        }
        assert_eq!(
            input("delete_question_bank")["required"],
            json!(["collection"])
        );
        assert_eq!(
            input("batch_delete")["properties"]["items"]["items"]["required"],
            json!(["id", "kind"])
        );
    }

    #[test]
    fn only_scope_is_required_for_guidance_tools() {
        let list = tools_for_actor(&Actor::authenticated("owner", Role::Author));
        let input = |name: &str| &list.iter().find(|t| t["name"] == name).unwrap()["inputSchema"];
        for name in AUTHOR_ONLY_TOOLS
            .iter()
            .filter(|name| name.starts_with("save_"))
        {
            let key = if *name == "save_guidance" {
                "scope"
            } else {
                "id"
            };
            assert_eq!(input(name)["required"], json!([key]));
        }
        for name in ["save_guidance", "list_outdated_items"] {
            assert_eq!(
                input(name)["properties"]["scope"]["enum"],
                json!(GUIDANCE_SCOPES)
            );
        }
    }

    #[test]
    fn path_scope_is_editable_without_resending_the_route() {
        let list = tools_for_actor(&Actor::authenticated("owner", Role::Author));
        let schema = &list.iter().find(|t| t["name"] == "save_path").unwrap()["inputSchema"];
        assert_eq!(schema["required"], json!(["id"]));
        let fields = &schema["properties"];
        assert_eq!(
            fields["outcomes"]["items"]["required"],
            json!(["id", "text"])
        );
        let entry = &fields["exclusions"]["items"];
        assert_eq!(entry["required"], json!(["id", "title", "reason"]));
        assert_eq!(entry["properties"]["pointers"]["items"], string());
        assert!(entry["properties"].get("near").is_some());
    }

    #[test]
    fn mcp_advertises_concept_and_instructional_patch_fields() {
        let list = tools_for_actor(&Actor::authenticated("owner", Role::Author));
        let fields = |name: &str| {
            &list.iter().find(|t| t["name"] == name).unwrap()["inputSchema"]["properties"]
        };
        assert_eq!(fields("save_path")["assessments"], string_array());
        assert_eq!(
            fields("save_topic")["objectives"]["items"]["properties"]["concept_ids"],
            string_array()
        );
        assert_eq!(
            fields("save_resource")["links"]["items"]["properties"]["start_seconds"]["minimum"],
            0
        );
        assert_eq!(fields("save_topic")["sections"], sections_schema());
        let relations =
            &fields("save_knowledge")["links"]["items"]["properties"]["relation"]["enum"];
        for role in ["teaches", "demonstrates", "part_of"] {
            assert!(relations.as_array().unwrap().contains(&json!(role)));
        }
    }

    #[test]
    fn mcp_advertises_question_and_assessment_patch_fields() {
        let list = tools_for_actor(&Actor::authenticated("owner", Role::Author));
        let fields = |name: &str| {
            &list.iter().find(|t| t["name"] == name).unwrap()["inputSchema"]["properties"]
        };
        assert_eq!(fields("save_question")["difficulty"], difficulty_schema());
        assert_eq!(fields("search")["difficulty"], difficulty_schema());
        let assessment = fields("save_assessment");
        assert_eq!(assessment["shuffle"]["type"], "boolean");
        let rule = &assessment["draws"]["items"];
        assert_eq!(rule["required"], json!(["count"]));
        for key in [
            "tags",
            "difficulty",
            "question_ids",
            "target_id",
            "dimension",
            "objective_id",
            "selection",
        ] {
            assert!(rule["properties"].get(key).is_some());
        }
    }

    #[test]
    fn tutor_tools_accept_minimal_observations_and_grading() {
        let list = tools_for_actor(&Actor::authenticated("learner", Role::Learner));
        let input = |name: &str| &list.iter().find(|t| t["name"] == name).unwrap()["inputSchema"];
        let session = input("record_session");
        assert_eq!(session["required"], json!(["title"]));
        assert_eq!(
            session["properties"]["evidence"]["items"]["required"],
            json!(["target_id", "detail"])
        );
        assert_eq!(
            input("correct_evidence")["required"],
            json!(["supersedes_id", "detail"])
        );
        assert_eq!(
            input("evaluate_answer")["properties"]["evaluation"]["required"],
            json!(["score", "feedback"])
        );
    }

    #[test]
    fn only_admins_discover_curriculum_deletion_in_single_and_batch_tools() {
        for role in [Role::Author, Role::Admin] {
            let list = tools_for_actor(&Actor::authenticated("user", role));
            let batch = list
                .iter()
                .find(|tool| tool["name"] == "batch_delete")
                .unwrap();
            let kinds = batch["inputSchema"]["properties"]["items"]["items"]["properties"]["kind"]
                ["enum"]
                .as_array()
                .unwrap();
            for kind in ["path", "topic", "lesson"] {
                assert_eq!(kinds.contains(&json!(kind)), role == Role::Admin);
                assert_eq!(
                    list.iter().any(|t| t["name"] == format!("delete_{kind}")),
                    role == Role::Admin
                );
            }
            assert!(kinds.contains(&json!("question")));
        }
    }

    #[test]
    fn deletion_tools_are_marked_destructive() {
        let list = tools_for_actor(&Actor::authenticated("owner", Role::Admin));
        for name in DELETE_TOOLS {
            let entry = list.iter().find(|t| t["name"] == *name).unwrap();
            assert_eq!(entry["annotations"]["destructiveHint"], true);
            assert_eq!(entry["annotations"]["readOnlyHint"], false);
        }
    }

    #[test]
    fn tool_surface_is_domain_native_and_draft_free() {
        let author = Actor::authenticated("owner", Role::Author);
        let list = tools_for_actor(&author);
        let names: Vec<&str> = list.iter().filter_map(|t| t["name"].as_str()).collect();
        assert_eq!(names.len(), 42);
        let required = [
            "orient",
            "guide",
            "search",
            "read",
            "get_path",
            "get_instruction",
            "get_widget_build",
            "submit_question_review",
            "get_question_reviews",
            "save_knowledge",
            "save_widget",
            "check_widget",
            "create_upload",
            "delete_widget",
            "save_resource",
            "save_topic",
            "save_path",
            "save_question",
            "save_assessment",
            "save_branch",
            "batch_save",
            "record_activity",
            "record_session",
            "save_note",
            "correct_evidence",
        ];
        assert!(required.iter().all(|name| names.contains(name)));
        let retired = [
            "propose_content",
            "propose_content_bundle",
            "propose_path_change",
            "apply_path_change",
            "publish_draft",
        ];
        assert!(retired.iter().all(|name| !names.contains(name)));

        let learner = Actor::authenticated("student", Role::Learner);
        let learner_tools = tools_for_actor(&learner);
        let learner_names: Vec<&str> = learner_tools
            .iter()
            .filter_map(|t| t["name"].as_str())
            .collect();
        assert_eq!(learner_names.len(), 22);
        assert!(
            AUTHOR_ONLY_TOOLS
                .iter()
                .chain(DELETE_TOOLS)
                .all(|name| !learner_names.contains(name))
        );
        assert!(learner_names.contains(&"save_note"));
        assert!(learner_names.contains(&"start_assessment"));
    }
}
