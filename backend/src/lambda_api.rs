use crate::{
    application::Application,
    auth::{self, Actor},
    domain::{Package, RevisionProvenance},
    error::{Error, Result},
    mcp::{self, MCP_PROTOCOL_VERSION, McpHttpReply},
};
use flate2::{Compression, write::GzEncoder};
use lambda_http::{
    Body, Request, Response,
    http::{HeaderMap, StatusCode},
};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

/// Maximum accepted request body size on the Lambda boundary (768 KiB).
/// Leaves headroom for headers and JSON escaping within ALB's 1 MiB Lambda
/// request envelope while supporting bulk authoring and widget source payloads.
pub const MAX_REQUEST_BODY_BYTES: usize = 768 * 1024;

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

fn accepts_gzip(headers: &HeaderMap) -> bool {
    headers
        .get_all("accept-encoding")
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(','))
        .any(|entry| {
            let mut parts = entry.split(';').map(str::trim);
            parts
                .next()
                .is_some_and(|name| name.eq_ignore_ascii_case("gzip"))
                && parts.next().is_none_or(positive_quality)
        })
}

fn positive_quality(parameter: &str) -> bool {
    let Some((name, value)) = parameter.split_once('=') else {
        return false;
    };
    name.trim().eq_ignore_ascii_case("q")
        && value
            .trim()
            .parse::<f32>()
            .is_ok_and(|q| q > 0.0 && q <= 1.0)
}

// ALB limits the entire Lambda response to 1 MiB, including JSON escaping or
// base64. Compress the authoring export before lambda_http builds that envelope.
fn package_response(
    headers: &HeaderMap,
    origin: &str,
    package: Value,
) -> std::result::Result<Response<Body>, lambda_http::Error> {
    let builder = cors_builder(StatusCode::OK, origin)
        .header("content-type", "application/json")
        .header("cache-control", "private, no-store")
        .header("vary", "Accept-Encoding");
    if !accepts_gzip(headers) {
        let text = package.to_string();
        // Leave room for the status and headers around the escaped body.
        if serde_json::to_vec(&text)?.len() > 1024 * 1024 - 4096 {
            return Ok(builder.status(StatusCode::NOT_ACCEPTABLE).body(Body::Text(
                json!({"error": "This package is too large for an uncompressed download.",
                       "next_action": "Retry with Accept-Encoding: gzip."})
                .to_string(),
            ))?);
        }
        return Ok(builder.body(Body::Text(text))?);
    }
    let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
    serde_json::to_writer(&mut encoder, &package)?;
    Ok(builder
        .header("content-encoding", "gzip")
        .body(Body::Binary(encoder.finish()?))?)
}

fn empty_response(status: StatusCode, origin: &str) -> Response<Body> {
    cors_builder(status, origin)
        .body(Body::Empty)
        .expect("empty response")
}

fn error_response(err: Error, origin: &str) -> Response<Body> {
    let (status, _) = err.status_and_message();
    json_response(status, origin, err.recovery_payload())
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
    if bytes.len() > MAX_REQUEST_BODY_BYTES {
        return Err(Error::PayloadTooLarge(format!(
            "request body is {} bytes; maximum allowed is {MAX_REQUEST_BODY_BYTES} bytes",
            bytes.len()
        )));
    }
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
            let actor = match state.app.resolve_actor(&user.sub).await {
                Ok(actor) => actor,
                Err(err) => return error_response(err, &state.allowed_origin),
            };
            let payload: Value = match parse_body(request.body()) {
                Ok(v) => v,
                Err(err) => return error_response(err, &state.allowed_origin),
            };
            match mcp::handle_request(&state.app, &actor, payload).await {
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

/// Unauthenticated public API boundary. Intentionally ignores any Authorization header so
/// a spoofed token sent to an unauthenticated ALB route can never elevate privileges.
async fn handle_public_api(request: &Request, state: &LambdaState) -> Result<Value> {
    let method = request.method().as_str();
    let path = request.uri().path();
    let actor = Actor::anonymous();

    if method == "GET" && path == "/api/public/packages" {
        return state.app.store.packages().await;
    }
    if method == "POST"
        && let Some(raw_op) = path.strip_prefix("/api/public/operations/")
    {
        let op = decode_path_segment(raw_op)?;
        let args: Value = parse_body(request.body())?;
        return state.app.execute(&actor, &op, args).await;
    }
    Err(Error::Missing(format!("unknown route {method} {path}")))
}

async fn handle_api(request: &Request, state: &LambdaState) -> Result<Value> {
    let user = require_user(request)?;
    let actor = state.app.resolve_actor(&user.sub).await?;
    let method = request.method().as_str();
    let path = request.uri().path();

    if method == "GET" && path == "/api/packages" {
        return state.app.store.packages().await;
    }
    if method == "POST" && path == "/api/packages/import" {
        let author = actor.require_author()?;
        let pkg: Package = parse_body(request.body())?;
        let prov = RevisionProvenance::authoring(author, "web_import");
        return state.app.store.import_with_provenance(pkg, &prov).await;
    }
    if method == "GET"
        && let Some(raw_id) = path.strip_prefix("/api/packages/")
    {
        actor.require_author()?;
        let id = decode_path_segment(raw_id)?;
        let pkg = state.app.store.export(&id).await?;
        return Ok(serde_json::to_value(pkg)?);
    }
    if method == "POST"
        && let Some(raw_op) = path.strip_prefix("/api/operations/")
    {
        let op = decode_path_segment(raw_op)?;
        let args: Value = parse_body(request.body())?;
        return state.app.execute(&actor, &op, args).await;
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
    if path.starts_with("/api/public/") {
        return Ok(match handle_public_api(&request, state).await {
            Ok(val) => json_response(StatusCode::OK, &state.allowed_origin, val),
            Err(err) => error_response(err, &state.allowed_origin),
        });
    }
    if path.starts_with("/api/") {
        let val = match handle_api(&request, state).await {
            Ok(val) => val,
            Err(err) => return Ok(error_response(err, &state.allowed_origin)),
        };
        if method == "GET" && path.starts_with("/api/packages/") {
            return package_response(request.headers(), &state.allowed_origin, val);
        }
        return Ok(json_response(StatusCode::OK, &state.allowed_origin, val));
    }
    Ok(json_response(
        StatusCode::NOT_FOUND,
        &state.allowed_origin,
        json!({ "error": "not found" }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_body_enforces_request_size_limit() {
        let ok_body = Body::Text(format!(r#"{{"text":"{}"}}"#, "a".repeat(32 * 1024)));
        let parsed: Value = parse_body(&ok_body).expect("32 KiB payload should parse");
        assert_eq!(parsed["text"].as_str().map(str::len), Some(32 * 1024));

        let oversized = Body::Text(format!(
            r#"{{"text":"{}"}}"#,
            "a".repeat(MAX_REQUEST_BODY_BYTES)
        ));
        let err = parse_body::<Value>(&oversized).expect_err("oversized payload must fail");
        let (status, _) = err.status_and_message();
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(err.recovery_payload()["code"], "payload_too_large");
    }
}
