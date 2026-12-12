use crate::{
    application::Application,
    auth,
    domain::{Entry, Package, RevisionProvenance},
    error::{Error, Result},
    mcp::{self, MCP_PROTOCOL_VERSION, McpHttpReply},
};
use lambda_http::{Body, Request, Response, http::StatusCode};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Debug, Default, Deserialize)]
struct PublishDraftRequest {
    #[serde(default)]
    entries: Option<Vec<Entry>>,
    #[serde(default)]
    rationale: Option<String>,
}

#[derive(Clone)]
pub struct LambdaState {
    pub app: Application,
    pub api_base_url: String,
    pub allowed_origin: String,
}

fn cors_builder(status: StatusCode, origin: &str) -> lambda_http::http::response::Builder {
    Response::builder()
        .status(status)
        .header("access-control-allow-origin", origin)
        .header("access-control-allow-headers", "authorization,content-type")
        .header("access-control-allow-methods", "GET,POST,HEAD,OPTIONS")
}

fn json_response(status: StatusCode, origin: &str, body: Value) -> Response<Body> {
    cors_builder(status, origin)
        .header("content-type", "application/json")
        .body(Body::Text(body.to_string()))
        .expect("json response")
}

fn empty_response(status: StatusCode, origin: &str) -> Response<Body> {
    cors_builder(status, origin)
        .body(Body::Empty)
        .expect("empty response")
}

fn error_response(err: Error, origin: &str) -> Response<Body> {
    let (status, message) = err.status_and_message();
    json_response(status, origin, json!({ "error": message }))
}

fn mcp_unauthorized(state: &LambdaState) -> Response<Body> {
    let challenge = format!(
        "Bearer resource_metadata=\"{}/.well-known/oauth-protected-resource\"",
        state.api_base_url.trim_end_matches('/')
    );
    cors_builder(StatusCode::UNAUTHORIZED, &state.allowed_origin)
        .header("www-authenticate", challenge)
        .header("content-type", "application/json")
        .body(Body::Text(json!({ "error": "unauthorized" }).to_string()))
        .expect("unauthorized response")
}

fn parse_body<T: DeserializeOwned>(body: &Body) -> Result<T> {
    let bytes = match body {
        Body::Empty => &[][..],
        Body::Text(text) => text.as_bytes(),
        Body::Binary(bytes) => bytes.as_slice(),
    };
    serde_json::from_slice(bytes).map_err(|e| Error::Invalid(format!("invalid JSON body: {e}")))
}

fn decode_path_segment(raw: &str) -> Result<String> {
    let parsed = url::Url::parse(&format!("https://pathiel.invalid/{raw}"))
        .map_err(|_| Error::Invalid("invalid path segment".into()))?;
    let segment = parsed.path().trim_start_matches('/');
    let decoded = url::form_urlencoded::parse(format!("v={segment}").as_bytes())
        .next()
        .map(|(_, v)| v.into_owned())
        .unwrap_or_else(|| segment.to_owned());
    Ok(decoded)
}

fn require_user(request: &Request) -> Result<auth::UserContext> {
    let header = request
        .headers()
        .get("authorization")
        .and_then(|v| v.to_str().ok());
    auth::authenticate_header(header)
}

async fn handle_mcp(request: Request, state: &LambdaState) -> Response<Body> {
    match request.method().as_str() {
        "HEAD" => cors_builder(StatusCode::OK, &state.allowed_origin)
            .header("mcp-protocol-version", MCP_PROTOCOL_VERSION)
            .body(Body::Empty)
            .expect("head response"),
        "GET" | "DELETE" => empty_response(StatusCode::METHOD_NOT_ALLOWED, &state.allowed_origin),
        "POST" => {
            let Ok(user) = require_user(&request) else {
                return mcp_unauthorized(state);
            };
            let payload: Value = match parse_body(request.body()) {
                Ok(v) => v,
                Err(err) => return error_response(err, &state.allowed_origin),
            };
            match mcp::handle_request(&state.app, &user.sub, payload).await {
                McpHttpReply::Accepted => {
                    empty_response(StatusCode::ACCEPTED, &state.allowed_origin)
                }
                McpHttpReply::Json(val) => {
                    json_response(StatusCode::OK, &state.allowed_origin, val)
                }
            }
        }
        _ => empty_response(StatusCode::METHOD_NOT_ALLOWED, &state.allowed_origin),
    }
}

async fn handle_api(request: Request, state: &LambdaState) -> Result<Value> {
    let user = require_user(&request)?;
    let method = request.method().as_str();
    let path = request.uri().path();

    if method == "GET" && path == "/api/packages" {
        return state.app.store.packages().await;
    }
    if method == "POST" && path == "/api/packages/import" {
        let pkg: Package = parse_body(request.body())?;
        let prov = RevisionProvenance::authoring(&user.sub, "web_import");
        return state.app.store.import_with_provenance(pkg, &prov).await;
    }
    if method == "POST"
        && let Some(rest) = path.strip_prefix("/api/drafts/")
        && let Some(raw_id) = rest.strip_suffix("/publish")
    {
        let draft_id = Uuid::parse_str(&decode_path_segment(raw_id)?)
            .map_err(|_| Error::Invalid("invalid draft ID".into()))?;
        let req: PublishDraftRequest = match request.body() {
            Body::Empty => PublishDraftRequest::default(),
            Body::Text(t) if t.trim().is_empty() => PublishDraftRequest::default(),
            other => parse_body(other)?,
        };
        return state
            .app
            .store
            .publish_draft(&user.sub, draft_id, req.entries, req.rationale.as_deref())
            .await;
    }
    if method == "GET"
        && let Some(raw_id) = path.strip_prefix("/api/packages/")
    {
        let id = decode_path_segment(raw_id)?;
        let pkg = state.app.store.export(&id).await?;
        return Ok(serde_json::to_value(pkg)?);
    }
    if method == "POST"
        && let Some(raw_op) = path.strip_prefix("/api/operations/")
    {
        let op = decode_path_segment(raw_op)?;
        let args: Value = parse_body(request.body())?;
        return state.app.execute(&user.sub, &op, args).await;
    }
    Err(Error::Missing(format!("unknown route {method} {path}")))
}

pub async fn handle_request(
    request: Request,
    state: &LambdaState,
) -> std::result::Result<Response<Body>, lambda_http::Error> {
    let method = request.method().as_str();
    let path = request.uri().path();

    if path == "/health" && matches!(method, "GET" | "HEAD") {
        return Ok(json_response(
            StatusCode::OK,
            &state.allowed_origin,
            json!({ "status": "ok", "runtime": "lambda" }),
        ));
    }
    if path == "/mcp" {
        return Ok(handle_mcp(request, state).await);
    }
    if path.starts_with("/api/") {
        return Ok(match handle_api(request, state).await {
            Ok(val) => json_response(StatusCode::OK, &state.allowed_origin, val),
            Err(err) => error_response(err, &state.allowed_origin),
        });
    }
    Ok(json_response(
        StatusCode::NOT_FOUND,
        &state.allowed_origin,
        json!({ "error": "not found" }),
    ))
}
