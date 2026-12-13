//! Stateless Streamable HTTP JSON-RPC 2.0 MCP handler over the shared domain-native Application boundary.
//! Operates at full parity with the web workspace: direct domain authoring, single-item and bulk writes,
//! JIT orientation/guidance, and structured error recovery.

use crate::{application::Application, auth::Actor};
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

fn links_schema() -> Value {
    json!({
        "type": "array",
        "items": schema(
            json!({
                "target_id": string(),
                "relation": {
                    "type": "string",
                    "enum": ["prerequisite", "related", "extension", "reference", "progression"]
                }
            }),
            &["target_id", "relation"],
        )
    })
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

fn orientation_and_reading_tools() -> Vec<Value> {
    vec![
        tool(
            "orient",
            "Get immediate workspace context: active learning paths and next topic, recent sessions, review gaps, pending rubric evaluations, and open notes/questions/gotchas.",
            json!({}),
            &[],
            true,
        ),
        tool(
            "guide",
            "Read just-in-time documentation for Pathiel workflows and contracts. Omit topic for index, or pass: overview, authoring, curriculum, assessments, evidence, links_and_markdown.",
            json!({ "topic": string() }),
            &[],
            true,
        ),
        tool(
            "search",
            "Search or browse published Pathiel paths, topics, lessons, concepts, terms, worked examples, articles, resources, and assessments (never answer keys).",
            json!({ "query": string(), "kind": string(), "tag": string() }),
            &[],
            true,
        ),
        tool(
            "read",
            "Read any published item in full with typed links, backlinks, and (by default) personal notes and understanding evidence. Answer keys are redacted.",
            json!({ "id": string(), "include_personal": { "type": "boolean" } }),
            &["id"],
            true,
        ),
        tool(
            "get_path",
            "Read a learning path's primary route, canonical and personal branches, topic summaries, activity, and understanding state.",
            json!({ "id": string() }),
            &["id"],
            true,
        ),
    ]
}

fn authoring_tools() -> Vec<Value> {
    vec![
        tool(
            "save_knowledge",
            "Create or revise a lesson, concept, term, article, or worked_example directly. Pass expected_revision when updating an existing item.",
            json!({
                "id": string(),
                "kind": { "type": "string", "enum": ["lesson", "concept", "term", "article", "worked_example"] },
                "title": string(),
                "summary": string(),
                "body": string(),
                "tags": string_array(),
                "aliases": string_array(),
                "links": links_schema(),
                "collection": string(),
                "expected_revision": { "type": "integer" },
                "provider": string(),
                "rationale": string(),
                "citations": string_array()
            }),
            &["id", "kind", "title"],
            false,
        ),
        tool(
            "save_resource",
            "Create or revise an external resource (paper, lecture, course, book, video, repository) directly.",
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
                "links": links_schema(),
                "collection": string(),
                "expected_revision": { "type": "integer" },
                "provider": string(),
                "rationale": string(),
                "citations": string_array()
            }),
            &["id", "title", "url", "resource_type"],
            false,
        ),
        tool(
            "save_topic",
            "Create or revise a reusable topic with objectives, materials, curated resources, assessments, and prerequisite topic IDs.",
            json!({
                "id": string(),
                "title": string(),
                "summary": string(),
                "body": string(),
                "depth": string(),
                "objectives": { "type": "array", "items": schema(json!({ "id": string(), "text": string() }), &["id", "text"]) },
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
                "links": links_schema(),
                "collection": string(),
                "expected_revision": { "type": "integer" },
                "provider": string(),
                "rationale": string(),
                "citations": string_array()
            }),
            &["id", "title"],
            false,
        ),
        tool(
            "save_path",
            "Create or revise a learning path with its goal, primary topic sequence, and canonical branches.",
            json!({
                "id": string(),
                "title": string(),
                "summary": string(),
                "goal": string(),
                "body": string(),
                "primary": string_array(),
                "branches": { "type": "array", "items": object() },
                "tags": string_array(),
                "links": links_schema(),
                "collection": string(),
                "expected_revision": { "type": "integer" },
                "provider": string(),
                "rationale": string(),
                "citations": string_array()
            }),
            &["id", "title", "goal", "primary"],
            false,
        ),
        tool(
            "save_branch",
            "Add or update a branch on a learning path. Use scope='personal' for a learner-only branch or scope='canonical' to update the shared path directly.",
            json!({
                "path_id": string(),
                "scope": { "type": "string", "enum": ["personal", "canonical"] },
                "branch_id": string(),
                "title": string(),
                "description": string(),
                "from_topic": string(),
                "rejoin_topic": string(),
                "topics": string_array(),
                "expected_revision": { "type": "integer" },
                "provider": string(),
                "rationale": string(),
                "citations": string_array()
            }),
            &["path_id", "branch_id", "title", "topics"],
            false,
        ),
        tool(
            "save_question",
            "Create or revise a reusable question (7 kinds, deterministic or rubric answer key, linked to target topics/objectives/dimensions).",
            json!({
                "id": string(),
                "title": string(),
                "prompt": string(),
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
                "links": links_schema(),
                "collection": string(),
                "expected_revision": { "type": "integer" },
                "provider": string(),
                "rationale": string(),
                "citations": string_array()
            }),
            &[
                "id",
                "title",
                "prompt",
                "question_kind",
                "answer",
                "targets",
            ],
            false,
        ),
        tool(
            "save_assessment",
            "Create or revise an assessment (diagnostic, practice, quiz, test, or review) composed from published question IDs.",
            json!({
                "id": string(),
                "title": string(),
                "summary": string(),
                "body": string(),
                "mode": { "type": "string", "enum": ["diagnostic", "practice", "quiz", "test", "review"] },
                "questions": string_array(),
                "tags": string_array(),
                "links": links_schema(),
                "collection": string(),
                "expected_revision": { "type": "integer" },
                "provider": string(),
                "rationale": string(),
                "citations": string_array()
            }),
            &["id", "title", "mode", "questions"],
            false,
        ),
        tool(
            "batch_save",
            "Atomically create or revise multiple linked domain items (lessons, concepts, terms, articles, worked_examples, resources, topics, paths, questions, assessments) in one transaction. Call guide(topic='authoring') for item field contracts.",
            json!({
                "items": { "type": "array", "items": object() },
                "collection": string(),
                "provider": string(),
                "rationale": string(),
                "citations": string_array()
            }),
            &["items"],
            false,
        ),
    ]
}

const DELETE_TOOLS: &[&str] = &["delete_question", "delete_assessment", "batch_delete"];

fn deletion_tools() -> Vec<Value> {
    let revision = json!({"type":"integer", "minimum":1, "maximum":i32::MAX});
    let single = json!({
        "id": string(), "expected_revision": revision,
        "provider": string(), "rationale": string(), "citations": string_array()
    });
    let item = schema(
        json!({
            "id": string(), "expected_revision": revision,
            "kind": {"enum":["question","assessment"], "type":"string"}
        }),
        &["id", "kind", "expected_revision"],
    );
    vec![
        tool(
            "delete_question",
            "Withdraw a question from publication and review, preserving pinned attempts. Remove published references first.",
            single.clone(),
            &["id", "expected_revision"],
            false,
        ),
        tool(
            "delete_assessment",
            "Withdraw an assessment after unlinking it from topics. Its questions remain available unless separately deleted.",
            single,
            &["id", "expected_revision"],
            false,
        ),
        tool(
            "batch_delete",
            "Atomically withdraw specified assessments and questions. References from other published items block the batch. Historical attempts remain available.",
            json!({
                "items": {"type":"array", "minItems":1, "items":item},
                "provider": string(), "rationale": string(), "citations": string_array()
            }),
            &["items"],
            false,
        ),
    ]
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
            "Start a targeted revision-pinned review attempt from explicit question_ids, target_ids, or the learner's active review gaps.",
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
            "After submission, evaluate a rubric-based answer with score 0..1, criterion_results, feedback, and source provenance.",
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
                    &["score", "feedback", "source"],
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
            "Record a study or tutoring session with notes, gotchas, open_questions, recommendations, and concrete performance evidence. Pass idempotency_key for retry safety.",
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
                        &["target_id", "outcome", "dimension", "detail"],
                    )
                }
            }),
            &["title", "source"],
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
            "Supersede an earlier learning evidence record with corrected outcome and rationale while preserving history.",
            json!({
                "supersedes_id": string(),
                "outcome": {
                    "type": "string",
                    "enum": ["familiar", "success", "difficulty", "correction"]
                },
                "detail": string(),
                "source": source_schema()
            }),
            &["supersedes_id", "outcome", "detail", "source"],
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
    let mut all = orientation_and_reading_tools();
    all.extend(authoring_tools());
    all.extend(deletion_tools());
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
        "instructions": "Pathiel is the learner's persistent knowledge library and understanding store. Start with orient() for live workspace context, and call guide(topic) on demand for authoring, curriculum, assessment, or evidence contracts. Writes commit directly in domain units with revision checks and provenance; never infer mastery from explanation alone."
    })
}

const AUTHOR_ONLY_TOOLS: &[&str] = &[
    "save_knowledge",
    "save_resource",
    "save_topic",
    "save_path",
    "save_question",
    "save_assessment",
    "batch_save",
];

fn tools_for_actor(actor: &Actor) -> Vec<Value> {
    if actor.can_author() {
        return tools();
    }
    tools()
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
    let result = match app.execute(actor, name, arguments).await {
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
    fn deletion_tools_are_marked_destructive() {
        let list = tools_for_actor(&Actor::authenticated("owner", Role::Author));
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
        assert_eq!(names.len(), 30);
        let required = [
            "orient",
            "guide",
            "search",
            "read",
            "get_path",
            "save_knowledge",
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
        assert_eq!(learner_names.len(), 20);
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
