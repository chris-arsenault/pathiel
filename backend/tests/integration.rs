use base64::Engine;
use lambda_http::{Body, http::Request, http::StatusCode};
use pathiel::{
    application::Application,
    content::Store,
    db,
    domain::Package,
    lambda_api::{LambdaState, handle_request},
};
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use testcontainers_modules::{
    postgres::Postgres,
    testcontainers::{ImageExt, runners::AsyncRunner},
};
use uuid::Uuid;

fn make_bearer_jwt(sub: &str) -> String {
    let header = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(r#"{"alg":"RS256"}"#);
    let payload =
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(format!(r#"{{"sub":"{sub}"}}"#));
    format!("Bearer {header}.{payload}.sig")
}

async fn setup_app() -> (
    testcontainers_modules::testcontainers::ContainerAsync<Postgres>,
    Application,
) {
    db::install_rustls_provider();
    let container = Postgres::default()
        .with_tag("16")
        .start()
        .await
        .expect("start postgres container");
    let port = container.get_host_port_ipv4(5432).await.expect("pg port");
    let url = format!("postgres://postgres:postgres@127.0.0.1:{port}/postgres");
    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&url)
        .await
        .expect("connect test postgres");
    db::run_migrations(&pool).await.expect("run migrations");
    (
        container,
        Application {
            store: Store { pool },
        },
    )
}

#[tokio::test]
async fn seed_vertical_slice_and_lambda_mcp_flow() {
    let (_container, app) = setup_app().await;

    let raw = tokio::fs::read("../content/deep-learning/package.json")
        .await
        .expect("read seed package");
    let pkg: Package = serde_json::from_slice(&raw).expect("parse seed package");
    let first = app.store.import(pkg.clone()).await.expect("first import");
    assert_eq!(first["changed"], 52);
    assert_eq!(first["unchanged"], 0);

    let second = app.store.import(pkg).await.expect("idempotent import");
    assert_eq!(second["changed"], 0);
    assert_eq!(second["unchanged"], 52);

    // Path retrieval & search
    let path = app
        .execute(
            "alice",
            "get_learning_path",
            json!({ "id": "dl:advanced-path" }),
        )
        .await
        .expect("get_learning_path");
    assert_eq!(path["topics"].as_array().expect("topics").len(), 15);

    // Revision-pinned assessment + redaction before submit + grading + rubric evaluation
    let started = app
        .execute("alice", "start_assessment", json!({ "id": "dl:moe-test" }))
        .await
        .expect("start_assessment");
    let attempt_id = started["attempt"]["id"].as_str().expect("attempt id");
    let questions = started["questions"].as_array().expect("questions");
    assert!(!questions.is_empty());
    assert!(questions[0].get("answer_key").is_none());

    for q in questions {
        let qid = q["question"]["id"].as_str().expect("question id");
        let kind = q["question"]["data"]["question_kind"]
            .as_str()
            .expect("kind");
        let answer = match kind {
            "single_choice" => json!(q["question"]["data"]["choices"][0]["id"]),
            "multiple_choice" => json!([q["question"]["data"]["choices"][0]["id"]]),
            _ => json!("Detailed reasoning response."),
        };
        app.execute(
            "alice",
            "record_answer",
            json!({ "attempt_id": attempt_id, "question_id": qid, "answer": answer }),
        )
        .await
        .expect("record_answer");
    }

    let submitted = app
        .execute(
            "alice",
            "submit_assessment",
            json!({ "attempt_id": attempt_id }),
        )
        .await
        .expect("submit_assessment");
    assert!(!submitted["attempt"]["submitted_at"].is_null());
    assert!(submitted["questions"][0].get("answer_key").is_some());

    // Tutor session + personal branch proposal + learner isolation
    let proposal = app
        .execute(
            "alice",
            "propose_path_change",
            json!({
                "path_id": "dl:advanced-path",
                "branch": {
                    "id": "custom-branch",
                    "title": "Focused review",
                    "description": "Extra review branch",
                    "from_topic": "dl:optimization",
                    "topics": ["dl:gradient-interference"]
                },
                "source": { "kind": "tutor_observation", "provider": "Claude" }
            }),
        )
        .await
        .expect("propose_path_change");
    let proposal_id = proposal["artifacts"][0].as_str().expect("proposal id");
    assert!(Uuid::parse_str(proposal_id).is_ok());

    app.execute(
        "alice",
        "apply_path_change",
        json!({ "proposal_id": proposal_id }),
    )
    .await
    .expect("apply_path_change");

    let alice_path = app
        .execute(
            "alice",
            "get_learning_path",
            json!({ "id": "dl:advanced-path" }),
        )
        .await
        .expect("alice path");
    assert_eq!(
        alice_path["personal_branches"]
            .as_array()
            .expect("branches")
            .len(),
        1
    );
    let bob_path = app
        .execute(
            "bob",
            "get_learning_path",
            json!({ "id": "dl:advanced-path" }),
        )
        .await
        .expect("bob path");
    assert!(
        bob_path["personal_branches"]
            .as_array()
            .expect("branches")
            .is_empty()
    );

    // Export excludes personal state
    let exported = app.store.export("deep-learning").await.expect("export");
    assert_eq!(exported.entries.len(), 52);

    // Lambda HTTP API + MCP auth checks
    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };

    let head_req = Request::builder()
        .method("HEAD")
        .uri("https://api.pathiel.ahara.io/mcp")
        .body(Body::Empty)
        .expect("head req");
    let head_res = handle_request(head_req, &state).await.expect("head res");
    assert_eq!(head_res.status(), StatusCode::OK);
    assert!(head_res.headers().contains_key("mcp-protocol-version"));

    let unauth_mcp = Request::builder()
        .method("POST")
        .uri("https://api.pathiel.ahara.io/mcp")
        .body(Body::Text(
            r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#.into(),
        ))
        .expect("unauth req");
    let unauth_res = handle_request(unauth_mcp, &state)
        .await
        .expect("unauth res");
    assert_eq!(unauth_res.status(), StatusCode::UNAUTHORIZED);
    assert!(unauth_res.headers().contains_key("www-authenticate"));

    let auth_mcp = Request::builder()
        .method("POST")
        .uri("https://api.pathiel.ahara.io/mcp")
        .header("authorization", make_bearer_jwt("alice"))
        .body(Body::Text(
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": { "name": "search_knowledge", "arguments": { "query": "mixture" } }
            })
            .to_string(),
        ))
        .expect("auth req");
    let auth_res = handle_request(auth_mcp, &state).await.expect("auth res");
    assert_eq!(auth_res.status(), StatusCode::OK);
    let Body::Text(body) = auth_res.body() else {
        panic!("expected json text response");
    };
    let parsed: Value = serde_json::from_str(body).expect("parse mcp json");
    assert_eq!(parsed["result"]["isError"], false);
}
