use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, head, post},
};
use pathiel::{
    application::Application,
    auth::{Actor, Role},
    content::Store,
    db,
    domain::{Package, RevisionProvenance},
    error::{Error, Result},
    mcp::{self, MCP_PROTOCOL_VERSION, McpHttpReply},
    uploads,
};
use serde_json::{Value, json};
use std::{
    env,
    net::{Ipv4Addr, SocketAddr},
};

#[derive(Clone)]
struct LocalState {
    app: Application,
    actor: Actor,
}

// Protect the unauthenticated local dev server from browser cross-origin requests and DNS rebinding.
// Not an authentication implementation. Never expose the server through an external proxy.
fn local_request(headers: &HeaderMap) -> Result<()> {
    let host = headers
        .get("host")
        .and_then(|x| x.to_str().ok())
        .unwrap_or("");
    let host = host.split(':').next().unwrap_or("");
    if !matches!(host, "localhost" | "127.0.0.1") {
        return Err(Error::Forbidden("local host only".into()));
    }
    if let Some(origin) = headers.get("origin").and_then(|x| x.to_str().ok()) {
        let parsed =
            url::Url::parse(origin).map_err(|_| Error::Forbidden("invalid origin".into()))?;
        if !matches!(parsed.host_str(), Some("localhost" | "127.0.0.1")) {
            return Err(Error::Forbidden("local origin only".into()));
        }
    }
    Ok(())
}

async fn operation(
    State(state): State<LocalState>,
    headers: HeaderMap,
    Path(op): Path<String>,
    Json(args): Json<Value>,
) -> Result<Json<Value>> {
    local_request(&headers)?;
    Ok(Json(state.app.execute(&state.actor, &op, args).await?))
}

async fn public_operation(
    State(state): State<LocalState>,
    headers: HeaderMap,
    Path(op): Path<String>,
    Json(args): Json<Value>,
) -> Result<Json<Value>> {
    local_request(&headers)?;
    Ok(Json(
        state.app.execute(&Actor::anonymous(), &op, args).await?,
    ))
}

async fn import(
    State(state): State<LocalState>,
    headers: HeaderMap,
    Json(pkg): Json<Package>,
) -> Result<Json<Value>> {
    local_request(&headers)?;
    let author = state.actor.require_author()?;
    let prov = RevisionProvenance::authoring(author, "web_import");
    Ok(Json(
        state.app.store.import_with_provenance(pkg, &prov).await?,
    ))
}

async fn export(
    State(state): State<LocalState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Package>> {
    local_request(&headers)?;
    state.actor.require_author()?;
    Ok(Json(state.app.store.export(&id).await?))
}

async fn packages(State(state): State<LocalState>, headers: HeaderMap) -> Result<Json<Value>> {
    local_request(&headers)?;
    Ok(Json(state.app.store.packages().await?))
}

async fn mcp_head() -> (StatusCode, HeaderMap) {
    let mut headers = HeaderMap::new();
    headers.insert(
        "mcp-protocol-version",
        MCP_PROTOCOL_VERSION
            .parse()
            .expect("valid protocol version header"),
    );
    (StatusCode::OK, headers)
}

async fn mcp_http(
    State(state): State<LocalState>,
    headers: HeaderMap,
    Json(req): Json<Value>,
) -> Response {
    if let Err(err) = local_request(&headers) {
        return err.into_response();
    }
    match mcp::handle_request(&state.app, &state.actor, req).await {
        McpHttpReply::Accepted => StatusCode::ACCEPTED.into_response(),
        McpHttpReply::Json(val) => Json(val).into_response(),
    }
}

async fn health() -> Json<Value> {
    Json(json!({ "status": "ok", "runtime": "local-only" }))
}

fn local_actor() -> Actor {
    let learner = env::var("PATHIEL_LOCAL_LEARNER").unwrap_or_else(|_| "local-owner".into());
    match env::var("PATHIEL_LOCAL_ROLE").as_deref() {
        Ok("anonymous") => Actor::anonymous(),
        Ok("learner") => Actor::authenticated(learner, Role::Learner),
        Ok("author") => Actor::authenticated(learner, Role::Author),
        Ok("admin") | Err(env::VarError::NotPresent) => Actor::authenticated(learner, Role::Admin),
        _ => panic!("PATHIEL_LOCAL_ROLE must be anonymous, learner, author or admin"),
    }
}

async fn serve(
    app: Application,
) -> std::result::Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let port = env::var("PATHIEL_PORT")
        .unwrap_or_else(|_| "8080".into())
        .parse::<u16>()?;
    let state = LocalState {
        app,
        actor: local_actor(),
    };
    let router = Router::new()
        .route("/health", get(health))
        .route("/api/public/operations/{op}", post(public_operation))
        .route("/api/public/packages", get(packages))
        .route("/api/operations/{op}", post(operation))
        .route("/api/packages", get(packages))
        .route("/api/packages/import", post(import))
        .route("/api/packages/{id}", get(export))
        .route(
            "/mcp",
            head(mcp_head)
                .post(mcp_http)
                .get(|| async { StatusCode::METHOD_NOT_ALLOWED })
                .delete(|| async { StatusCode::METHOD_NOT_ALLOWED }),
        )
        .layer(DefaultBodyLimit::max(16 * 1024 * 1024))
        .with_state(state);
    let listener =
        tokio::net::TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, port))).await?;
    tracing::info!(port, "Pathiel local runtime; do not expose externally");
    axum::serve(listener, router).await?;
    Ok(())
}

#[tokio::main]
async fn main() -> std::result::Result<(), Box<dyn std::error::Error + Send + Sync>> {
    db::install_rustls_provider();
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();

    let pool = db::connect_from_env().await?;
    db::run_migrations(&pool).await?;
    let owner_subject = env::var("OWNER_SUBJECT").ok();
    let app =
        Application::new(Store { pool }, owner_subject).with_media(uploads::Media::from_env());

    let mut args = env::args().skip(1);
    match args.next().as_deref() {
        Some("import") => {
            let file = args.next().ok_or("package path required")?;
            let pkg: Package = serde_json::from_slice(&tokio::fs::read(file).await?)?;
            println!("{}", app.store.import(pkg).await?);
        }
        Some("export") => {
            let id = args.next().ok_or("package ID required")?;
            println!(
                "{}",
                serde_json::to_string_pretty(&app.store.export(&id).await?)?
            );
        }
        Some("grant-author") => {
            let subject = args.next().ok_or("subject required")?;
            app.store.grant_author(&subject, Some("cli")).await?;
            println!("granted author role to {subject}");
        }
        Some("revoke-author") => {
            let subject = args.next().ok_or("subject required")?;
            let removed = app.store.revoke_author(&subject).await?;
            println!(
                "{}",
                if removed {
                    format!("revoked author role from {subject}")
                } else {
                    format!("{subject} did not hold an author grant")
                }
            );
        }
        Some("serve") | None => serve(app).await?,
        Some(other) => return Err(format!("unknown command: {other}").into()),
    }
    Ok(())
}
