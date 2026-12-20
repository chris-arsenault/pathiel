use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    PayloadTooLarge(String),
    #[error("{0}")]
    Missing(String),
    #[error("{0}")]
    Conflict(String),
    #[error(
        "Draw {draw} needs {requested} distinct questions. Only {available} can be allocated after fixed questions and other draws."
    )]
    InsufficientQuestions {
        draw: usize,
        requested: usize,
        available: usize,
    },
    #[error("published content still refers to the requested items")]
    ContentInUse(Vec<(String, String)>),
    #[error("deleted ID {0} is reserved for historical attempts")]
    DeletedId(String),
    #[error("guidance {scope} requires expected_revision {current_revision}")]
    GuidanceConflict {
        scope: String,
        current_revision: i32,
    },
    #[error("{item_id} requires expected_revision {current_revision}")]
    RevisionConflict {
        item_id: String,
        current_revision: i32,
    },
    #[error("{item_id} references unknown items: {}", missing_ids.join(", "))]
    UnknownReferences {
        item_id: String,
        missing_ids: Vec<String>,
    },
    #[error("{item_id} has Markdown blocks to fix: {}", block_summary(problems))]
    MarkdownBlocks {
        item_id: String,
        problems: Vec<Value>,
    },
    #[error(
        "{item_id} has an instructional design to fix: {}",
        design_summary(problems)
    )]
    InstructionalDesign {
        item_id: String,
        problems: Vec<Value>,
    },
    #[error("{0}")]
    Upload(String),
    #[error("This server has no file storage, so it cannot take uploads.")]
    UploadsUnavailable,
    #[error("widget compilation failed: {summary}")]
    WidgetCompile {
        summary: String,
        diagnostics: Vec<Value>,
    },
    #[error("{0}")]
    Forbidden(String),
    #[error("{0}")]
    Unauthorized(String),
    #[error(transparent)]
    Database(#[from] sqlx::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, Error>;

/// The first few block problems as one sentence each, for clients that show only the message.
fn block_summary(problems: &[Value]) -> String {
    let shown: Vec<String> = problems
        .iter()
        .take(3)
        .map(|p| {
            format!(
                "line {}: {}",
                p["line"],
                p["message"].as_str().unwrap_or_default()
            )
        })
        .collect();
    let more = problems.len().saturating_sub(shown.len());
    let rest = if more > 0 {
        format!(" (and {more} more)")
    } else {
        String::new()
    };
    format!("{}{rest}", shown.join(" "))
}

/// The first few design problems, for clients that show only the message.
fn design_summary(problems: &[Value]) -> String {
    let shown: Vec<&str> = problems
        .iter()
        .take(3)
        .filter_map(|p| p["message"].as_str())
        .collect();
    let more = problems.len().saturating_sub(shown.len());
    let rest = if more > 0 {
        format!(" (and {more} more)")
    } else {
        String::new()
    };
    format!("{}{rest}", shown.join(" "))
}

impl Error {
    pub fn status_and_message(&self) -> (StatusCode, String) {
        match self {
            Self::Invalid(s) | Self::Upload(s) => (StatusCode::BAD_REQUEST, s.clone()),
            Self::UploadsUnavailable => (StatusCode::SERVICE_UNAVAILABLE, self.to_string()),
            Self::PayloadTooLarge(s) => (StatusCode::PAYLOAD_TOO_LARGE, s.clone()),
            Self::UnknownReferences { .. }
            | Self::WidgetCompile { .. }
            | Self::MarkdownBlocks { .. }
            | Self::InstructionalDesign { .. } => (StatusCode::BAD_REQUEST, self.to_string()),
            Self::Missing(s) => (StatusCode::NOT_FOUND, s.clone()),
            Self::Conflict(s) => (StatusCode::CONFLICT, s.clone()),
            Self::InsufficientQuestions { .. }
            | Self::ContentInUse(_)
            | Self::DeletedId(_)
            | Self::GuidanceConflict { .. }
            | Self::RevisionConflict { .. } => (StatusCode::CONFLICT, self.to_string()),
            Self::Forbidden(s) => (StatusCode::FORBIDDEN, s.clone()),
            Self::Unauthorized(s) => (StatusCode::UNAUTHORIZED, s.clone()),
            Self::Database(_) | Self::Json(_) => {
                tracing::error!(error = %self, "request failed");
                (StatusCode::INTERNAL_SERVER_ERROR, "Internal error".into())
            }
        }
    }

    pub fn recovery_payload(&self) -> Value {
        let (_, message) = self.status_and_message();
        match self {
            Self::InsufficientQuestions {
                draw,
                requested,
                available,
            } => json!({
                "code":"insufficient_questions","error":message,"draw":draw,"requested":requested,"available":available,
                "next_action":"Add matching questions, broaden the filters, or reduce the count. Each question can appear only once."
            }),
            Self::ContentInUse(links) => json!({
                "code": "content_in_use",
                "error": message,
                "references": links.iter().map(|(target,source)| json!({"target_id":target,"source_id":source})).collect::<Vec<_>>(),
                "next_action": "Remove the listed references first. Use save_guidance for guidance exemplar lists, or include referring items in batch_delete if authorized and intended for deletion. Up to 25 references are shown."
            }),
            Self::DeletedId(id) => json!({
                "code": "deleted_id",
                "item_id": id,
                "error": message,
                "next_action": "Choose a new ID for replacement content and update its references."
            }),
            Self::GuidanceConflict {
                scope,
                current_revision,
            } => json!({
                "code":"revision_conflict","error":message,"scope":scope,"current_revision":current_revision,
                "next_action":format!("Read guide(topic='{scope}') and reconcile changes before retrying with expected_revision={current_revision}.")
            }),
            Self::RevisionConflict {
                item_id,
                current_revision,
            } => json!({
                "code": "revision_conflict",
                "error": message,
                "item_id": item_id,
                "current_revision": current_revision,
                "next_action": format!("Call read(id='{item_id}') to inspect the latest revision and retry with expected_revision={current_revision}.")
            }),
            Self::UnknownReferences {
                item_id,
                missing_ids,
            } => json!({
                "code": "unknown_reference",
                "error": message,
                "item_id": item_id,
                "missing_ids": missing_ids,
                "next_action": "Create referenced items first (or together via batch_save), or call search() to discover existing IDs."
            }),
            Self::MarkdownBlocks { item_id, problems } => json!({
                "code": "markdown_blocks",
                "error": message,
                "item_id": item_id,
                "problems": problems,
                "next_action": "Fix each listed line of the body and save again. Nothing was published. Call guide(topic='links_and_markdown') for the block names and how they nest."
            }),
            Self::InstructionalDesign { item_id, problems } => json!({
                "code": "instructional_design",
                "error": message,
                "item_id": item_id,
                "problems": problems,
                "next_action": "Fix each listed problem in instructional_design and save again. Nothing was published. Call guide(topic='instructional_design') for the questions a design answers and an example."
            }),
            Self::WidgetCompile {
                summary,
                diagnostics,
            } => json!({
                "code": "widget_compile_error",
                "error": summary,
                "diagnostics": diagnostics,
                "next_action": "Fix the reported compile diagnostics and retry check_widget or save_widget. Call guide(topic='widget_sdk') or guide(topic='widgets') for exact v1 TypeScript contracts and examples."
            }),
            Self::Upload(_) => json!({
                "code": "invalid_upload",
                "error": message,
                "next_action": "Send filename, content_type and bytes (the file's exact size) for one file. Call guide(topic='links_and_markdown') and read 'uploads' for the types and the size limit."
            }),
            Self::UploadsUnavailable => json!({
                "code": "uploads_unavailable",
                "error": message,
                "next_action": "Use the hosted Pathiel service to upload, or link an image that is already on the web by its https address."
            }),
            Self::Invalid(_) => json!({
                "code": "invalid_input",
                "error": message,
                "next_action": "Call guide(topic='authoring') or guide(topic='assessments') for exact field requirements."
            }),
            Self::PayloadTooLarge(_) => json!({
                "code": "payload_too_large",
                "error": message,
                "next_action": "Split large batch_save calls into smaller batches (for example, a few lessons or widgets per call)."
            }),
            Self::Missing(_) => json!({
                "code": "not_found",
                "error": message,
                "next_action": "Call search() or orient() to discover valid IDs."
            }),
            Self::Conflict(_) => json!({
                "code": "conflict",
                "error": message,
                "next_action": "Inspect the latest state with read(), get_path(), or get_attempt() before retrying."
            }),
            Self::Forbidden(_) => json!({
                "code": "forbidden",
                "error": message,
                "next_action": "Check request origin or authorization boundary."
            }),
            Self::Unauthorized(_) => json!({
                "code": "unauthorized",
                "error": message,
                "next_action": "Authenticate with a valid Ahara access token."
            }),
            Self::Database(_) | Self::Json(_) => json!({
                "code": "internal_error",
                "error": message,
                "next_action": "Retry the operation; if the failure persists, report the error."
            }),
        }
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let (status, _) = self.status_and_message();
        (status, Json(self.recovery_payload())).into_response()
    }
}
