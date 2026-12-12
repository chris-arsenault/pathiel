//! Stateless Streamable HTTP JSON-RPC 2.0 MCP handler over the shared Application boundary.
//! Canonical content publication and direct path acceptance are deliberately not exposed as MCP tools.

use crate::{application::Application, error::Error};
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
            "destructiveHint": false,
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

pub fn tools() -> Vec<Value> {
    vec![
        tool(
            "search_knowledge",
            "Search published Pathiel knowledge, paths and resources (never answer keys). Filter optionally by kind and tag.",
            json!({ "query": string(), "kind": string(), "tag": string() }),
            &[],
            true,
        ),
        tool(
            "list_content_inventory",
            "List published packages, content item IDs, revisions, path outlines and topic objectives (never answer keys) so drafts can link cleanly and set expected_revision.",
            json!({ "package_id": string(), "kind": string() }),
            &[],
            true,
        ),
        tool(
            "get_content",
            "Read published material, outbound links and backlinks.",
            json!({ "id": string() }),
            &["id"],
            true,
        ),
        tool(
            "get_learning_path",
            "Read path, topic outline, personal branches and completion activity.",
            json!({ "id": string() }),
            &["id"],
            true,
        ),
        tool(
            "get_learning_context",
            "Retrieve content, relevant links, notes and learner evidence for a topic or concept.",
            json!({ "id": string() }),
            &["id"],
            true,
        ),
        tool(
            "get_learner_profile",
            "Retrieve evidence, activity and evidence-derived understanding. Tutor observations are not mastery.",
            json!({ "target_id": string() }),
            &[],
            true,
        ),
        tool(
            "record_learning_session",
            "Record a tutoring session and meaningful outcomes. Pass idempotency_key for retry safety. Do not assume mastery because you explained material; record concrete evidence of learner performance.",
            json!({
                "title": string(),
                "summary": string(),
                "source": source_schema(),
                "idempotency_key": string(),
                "artifacts": {
                    "type": "array",
                    "items": schema(
                        json!({
                            "target_id": string(),
                            "related_ids": { "type": "array", "items": string() },
                            "kind": {
                                "type": "string",
                                "enum": ["note", "gotcha", "question", "recommendation", "path_proposal", "content_draft"]
                            },
                            "title": string(),
                            "body": string(),
                            "payload": object()
                        }),
                        &["kind", "title", "body"],
                    )
                },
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
            &["title", "summary", "source"],
            false,
        ),
        tool(
            "list_sessions",
            "List recent tutoring and study sessions with recorded artifacts and evidence for cross-assistant continuity.",
            json!({ "limit": { "type": "integer", "minimum": 1, "maximum": 100 } }),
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
            "list_annotations",
            "Read personal notes, gotchas, questions, drafts and proposals.",
            json!({ "target_id": string() }),
            &[],
            true,
        ),
        tool(
            "manage_annotations",
            "Edit or resolve a personal annotation; accepted proposals remain immutable.",
            json!({
                "id": string(),
                "title": string(),
                "body": string(),
                "status": { "type": "string", "enum": ["open", "resolved", "dismissed"] }
            }),
            &["id"],
            false,
        ),
        tool(
            "get_recommendations",
            "Get open recommendations, questions, proposals and evidence-based review gaps.",
            json!({}),
            &[],
            true,
        ),
        tool(
            "start_assessment",
            "Start a revision-pinned assessment attempt.",
            json!({ "id": string() }),
            &["id"],
            false,
        ),
        tool(
            "start_review_attempt",
            "Start a targeted revision-pinned review attempt composed from published reusable questions (by explicit question_ids, target_ids, or the learner's active review gaps).",
            json!({
                "title": string(),
                "target_ids": { "type": "array", "items": string() },
                "question_ids": { "type": "array", "items": string() },
                "limit": { "type": "integer", "minimum": 1, "maximum": 20 }
            }),
            &[],
            false,
        ),
        tool(
            "get_assessment",
            "Read attempt and permitted feedback; no answers before submission except practice/review after response.",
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
            "Persist a learner's actual answer; do not supply the learner's answer for them.",
            json!({ "attempt_id": string(), "question_id": string(), "answer": {} }),
            &["attempt_id", "question_id", "answer"],
            false,
        ),
        tool(
            "submit_assessment",
            "Finalize an attempt and return permitted answer keys and deterministic evaluations.",
            json!({ "attempt_id": string() }),
            &["attempt_id"],
            false,
        ),
        tool(
            "evaluate_answer",
            "After submission, evaluate a rubric-based answer. Include criterion evidence and feedback. Score 0 to 1.",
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
        tool(
            "propose_content",
            "Draft a single educational content entry without publishing it. Entry contains expected_revision (nullable) and document (id,title,summary,body,tags,links,data).",
            json!({
                "package_id": string(),
                "entry": object(),
                "rationale": string(),
                "citations": { "type": "array", "items": string() },
                "idempotency_key": string(),
                "source": source_schema()
            }),
            &["package_id", "entry", "source"],
            false,
        ),
        tool(
            "propose_content_bundle",
            "Draft a coherent multi-entry educational bundle (topics, lessons, concepts, examples, questions, assessments, optional branch_proposal) for explicit learner review and atomic batch publication in the web app. Never publishes canonical content directly.",
            json!({
                "package_id": string(),
                "package_title": string(),
                "package_version": string(),
                "title": string(),
                "rationale": string(),
                "citations": { "type": "array", "items": string() },
                "entries": { "type": "array", "items": object() },
                "branch_proposal": schema(
                    json!({
                        "path_id": string(),
                        "branch": schema(
                            json!({
                                "id": string(),
                                "title": string(),
                                "description": string(),
                                "from_topic": string(),
                                "rejoin_topic": string(),
                                "topics": { "type": "array", "items": string() }
                            }),
                            &["id", "title", "topics"],
                        )
                    }),
                    &["path_id", "branch"],
                ),
                "idempotency_key": string(),
                "source": source_schema()
            }),
            &["package_id", "title", "entries", "source"],
            false,
        ),
        tool(
            "propose_path_change",
            "Suggest a personal curriculum branch using existing topic IDs; learner approval applies it in the web app.",
            json!({
                "path_id": string(),
                "branch": schema(
                    json!({
                        "id": string(),
                        "title": string(),
                        "description": string(),
                        "from_topic": string(),
                        "rejoin_topic": string(),
                        "topics": { "type": "array", "items": string() }
                    }),
                    &["id", "title", "topics"],
                ),
                "idempotency_key": string(),
                "source": source_schema()
            }),
            &["path_id", "branch", "source"],
            false,
        ),
    ]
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
        "instructions": "Pathiel is the learner's persistent curriculum and evidence store. Retrieve context before tutoring. Record concrete learning outcomes with provenance; never infer mastery from your own explanation. Propose canonical material instead of publishing it."
    })
}

async fn handle_tool_call(
    app: &Application,
    user: &str,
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
    let result = match app.execute(user, name, arguments).await {
        Ok(value) => json!({
            "content": [{ "type": "text", "text": value.to_string() }],
            "structuredContent": { "result": value },
            "isError": false
        }),
        Err(err) => {
            let message = match err {
                Error::Database(_) | Error::Json(_) => "Operation failed".into(),
                other => other.to_string(),
            };
            json!({
                "content": [{ "type": "text", "text": message }],
                "isError": true
            })
        }
    };
    McpHttpReply::Json(json!({ "jsonrpc": "2.0", "id": id, "result": result }))
}

pub async fn handle_request(app: &Application, user: &str, request: Value) -> McpHttpReply {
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
            json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": tools() } }),
        ),
        "tools/call" => handle_tool_call(app, user, id, &params).await,
        _ => rpc_error(id, -32601, "Method not found"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tool_surface_excludes_canonical_publish_and_direct_path_apply() {
        let list = tools();
        let names: Vec<&str> = list.iter().filter_map(|t| t["name"].as_str()).collect();
        assert_eq!(names.len(), 22);
        let required = [
            "record_learning_session",
            "list_content_inventory",
            "propose_content",
            "propose_content_bundle",
            "propose_path_change",
            "list_sessions",
            "correct_evidence",
            "start_review_attempt",
        ];
        assert!(required.iter().all(|name| names.contains(name)));
        let forbidden = ["apply_path_change", "publish_draft", "import"];
        assert!(forbidden.iter().all(|name| !names.contains(name)));
    }
}
