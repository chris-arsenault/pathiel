use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    Missing(String),
    #[error("{0}")]
    Conflict(String),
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

impl Error {
    pub fn status_and_message(&self) -> (StatusCode, String) {
        match self {
            Self::Invalid(s) => (StatusCode::BAD_REQUEST, s.clone()),
            Self::Missing(s) => (StatusCode::NOT_FOUND, s.clone()),
            Self::Conflict(s) => (StatusCode::CONFLICT, s.clone()),
            Self::Forbidden(s) => (StatusCode::FORBIDDEN, s.clone()),
            Self::Unauthorized(s) => (StatusCode::UNAUTHORIZED, s.clone()),
            Self::Database(_) | Self::Json(_) => {
                tracing::error!(error = %self, "request failed");
                (StatusCode::INTERNAL_SERVER_ERROR, "Internal error".into())
            }
        }
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let (status, message) = self.status_and_message();
        (status, Json(json!({ "error": message }))).into_response()
    }
}
