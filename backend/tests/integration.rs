use base64::Engine;
use flate2::read::GzDecoder;
use lambda_http::{Body, http::Request, http::StatusCode};
use pathiel::{
    application::Application,
    auth::{Actor, Role},
    content::Store,
    db,
    lambda_api::{LambdaState, handle_request},
};
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use testcontainers_modules::{
    postgres::Postgres,
    testcontainers::{ImageExt, runners::AsyncRunner},
};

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
        Application::new(Store { pool }, Some("alice".into())),
    )
}

async fn mcp_call_json(state: &LambdaState, user: &str, name: &str, arguments: Value) -> Value {
    let payload = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": { "name": name, "arguments": arguments }
    });
    let req = Request::builder()
        .method("POST")
        .uri("https://api.pathiel.ahara.io/mcp")
        .header("authorization", make_bearer_jwt(user))
        .body(Body::Text(payload.to_string()))
        .expect("mcp req");
    let res = handle_request(req, state).await.expect("mcp res");
    assert_eq!(res.status(), StatusCode::OK);
    let Body::Text(body) = res.body() else {
        panic!("expected text");
    };
    serde_json::from_str(body).expect("parse mcp json")
}

async fn author_initial_module_via_batch_and_single(state: &LambdaState) {
    // Transactional batch_save directly over MCP (no package_id required!)
    let batch = mcp_call_json(
        state,
        "alice",
        "batch_save",
        json!({
            "collection": "deep-learning",
            "provider": "Claude",
            "rationale": "Author optimization and MoE core slice.",
            "items": [
                {
                    "kind": "concept",
                    "id": "dl:adamw",
                    "title": "Decoupled Weight Decay",
                    "summary": "Why L2 differs from weight decay under Adam.",
                    "body": "Adaptive scaling rescales the L2 gradient.",
                    "tags": ["optimization", "adamw"]
                },
                {
                    "kind": "question",
                    "id": "dl:q-choice",
                    "title": "AdamW vs L2",
                    "prompt": "Why does L2 regularization differ from decoupled weight decay in Adam?",
                    "question_kind": "single_choice",
                    "choices": [
                        { "id": "a", "text": "Adam scales the L2 term by inverse RMS gradient" },
                        { "id": "b", "text": "Adam ignores weight magnitudes" }
                    ],
                    "answer": { "type": "choices", "ids": ["a"] },
                    "explanation": "Adaptive second-moment scaling alters effective decay per coordinate.",
                    "targets": [
                        { "item_id": "dl:opt", "objective_id": "obj-wd", "dimension": "application" }
                    ]
                },
                {
                    "kind": "question",
                    "id": "dl:q-rubric",
                    "title": "Derive decoupled decay",
                    "prompt": "Derive the Adam update with L2 vs decoupled weight decay.",
                    "question_kind": "mathematical",
                    "answer": {
                        "type": "rubric",
                        "criteria": [
                            { "id": "update-eq", "description": "Writes both update equations", "weight": 0.5 },
                            { "id": "scaling", "description": "Shows 1/sqrt(v_t) rescaling", "weight": 0.5 }
                        ],
                        "model_answer": "Under L2, lambda*theta enters m_t and v_t."
                    },
                    "explanation": "Decoupled decay applies directly to parameters.",
                    "targets": [
                        { "item_id": "dl:opt", "objective_id": "obj-wd", "dimension": "derivation" }
                    ]
                },
                {
                    "kind": "assessment",
                    "id": "dl:opt-quiz",
                    "title": "Optimization Check",
                    "mode": "quiz",
                    "questions": ["dl:q-choice", "dl:q-rubric"]
                },
                {
                    "kind": "topic",
                    "id": "dl:opt",
                    "title": "Optimization Dynamics",
                    "summary": "Curvature and adaptive optimizers.",
                    "body": "Links to [AdamW](pathiel:dl:adamw).",
                    "depth": "graduate",
                    "objectives": [
                        { "id": "obj-wd", "text": "Distinguish decoupled weight decay from L2." }
                    ],
                    "materials": ["dl:adamw"],
                    "assessments": ["dl:opt-quiz"],
                    "tags": ["optimization"]
                },
                {
                    "kind": "topic",
                    "id": "dl:moe",
                    "title": "Mixture of Experts",
                    "summary": "Sparse routing and load balancing.",
                    "depth": "graduate",
                    "prerequisites": ["dl:opt"],
                    "objectives": [
                        { "id": "obj-route", "text": "Diagnose router collapse." }
                    ],
                    "tags": ["architecture", "moe"]
                },
                {
                    "kind": "path",
                    "id": "dl:path",
                    "title": "Advanced Deep Learning",
                    "summary": "Core study route.",
                    "goal": "Master deep learning mechanisms.",
                    "primary": ["dl:opt", "dl:moe"]
                }
            ]
        }),
    )
    .await;

    // Single-item save_knowledge inherits 'deep-learning' collection from 'dl:' namespace automatically
    let single = mcp_call_json(
        state,
        "alice",
        "save_knowledge",
        json!({
            "id": "dl:moe-bias",
            "kind": "concept",
            "title": "Auxiliary-Loss-Free Routing Bias",
            "summary": "Dynamic per-expert bias balancing.",
            "body": "Adjusts routing scores for [Mixture of Experts](pathiel:dl:moe).",
            "tags": ["moe"],
            "provider": "Claude",
            "rationale": "Add modern routing technique."
        }),
    )
    .await;

    // Stale expected_revision returns structured revision_conflict recovery payload
    let conflict = mcp_call_json(
        state,
        "alice",
        "save_knowledge",
        json!({
            "id": "dl:moe-bias",
            "kind": "concept",
            "title": "Auxiliary-Loss-Free Routing Bias (updated)",
            "body": "Updated text.",
            "expected_revision": 99
        }),
    )
    .await;

    assert_eq!(
        (
            batch["result"]["isError"].as_bool(),
            batch["result"]["structuredContent"]["result"]["changed"].as_u64(),
            single["result"]["structuredContent"]["result"]["saved"][0]["collection"].as_str(),
            conflict["result"]["isError"].as_bool(),
            conflict["result"]["structuredContent"]["code"].as_str(),
            conflict["result"]["structuredContent"]["current_revision"].as_i64()
        ),
        (
            Some(false),
            Some(7),
            Some("deep-learning"),
            Some(true),
            Some("revision_conflict"),
            Some(1)
        )
    );
}

async fn run_branch_and_activity_parity_checks(state: &LambdaState) {
    // Create a topic then attach a personal branch directly via save_branch (zero proposals!)
    mcp_call_json(
        state,
        "alice",
        "save_topic",
        json!({
            "id": "dl:moe-deep",
            "title": "MoE Routing Remediation",
            "summary": "Deep dive on router collapse.",
            "prerequisites": ["dl:moe"],
            "materials": ["dl:moe-bias"]
        }),
    )
    .await;

    let personal = mcp_call_json(
        state,
        "alice",
        "save_branch",
        json!({
            "path_id": "dl:path",
            "scope": "personal",
            "branch_id": "alice-moe-tangent",
            "title": "My MoE Deep Dive",
            "from_topic": "dl:moe",
            "topics": ["dl:moe-deep"]
        }),
    )
    .await;

    // Record activity directly over MCP
    let act = mcp_call_json(
        state,
        "alice",
        "record_activity",
        json!({ "id": "dl:opt", "event": "completed", "path_id": "dl:path" }),
    )
    .await;

    let alice_path = mcp_call_json(state, "alice", "get_path", json!({ "id": "dl:path" })).await;
    let bob_path = mcp_call_json(state, "bob", "get_path", json!({ "id": "dl:path" })).await;
    let alice_orient = mcp_call_json(state, "alice", "orient", json!({})).await;

    assert_eq!(
        (
            personal["result"]["isError"].as_bool(),
            act["result"]["isError"].as_bool(),
            alice_path["result"]["structuredContent"]["result"]["personal_branches"]
                .as_array()
                .unwrap()
                .len(),
            bob_path["result"]["structuredContent"]["result"]["personal_branches"]
                .as_array()
                .unwrap()
                .len(),
            alice_orient["result"]["structuredContent"]["result"]["paths"][0]["next_topic"]["id"]
                .as_str()
        ),
        (Some(false), Some(false), 1, 0, Some("dl:moe"))
    );
}

async fn run_session_idempotency_checks(state: &LambdaState) {
    let sess1 = mcp_call_json(
        state,
        "alice",
        "record_session",
        json!({
            "title": "AdamW tutoring",
            "summary": "Clarified L2 vs decoupled decay.",
            "idempotency_key": "sess-001",
            "source": { "kind": "tutor_observation", "provider": "ChatGPT" },
            "gotchas": [{ "target_id": "dl:opt", "title": "L2 scaling", "body": "L2 enters v_t." }]
        }),
    )
    .await;
    let sess2 = mcp_call_json(
        state,
        "alice",
        "record_session",
        json!({
            "title": "AdamW tutoring",
            "summary": "Clarified L2 vs decoupled decay.",
            "idempotency_key": "sess-001",
            "source": { "kind": "tutor_observation", "provider": "ChatGPT" }
        }),
    )
    .await;
    assert_eq!(
        (
            sess1["result"]["structuredContent"]["result"]["session_id"].clone(),
            sess2["result"]["structuredContent"]["result"]["replayed"].as_bool()
        ),
        (
            sess2["result"]["structuredContent"]["result"]["session_id"].clone(),
            Some(true)
        )
    );
}

async fn run_assessment_and_guide_checks(state: &LambdaState) {
    let guide_res = mcp_call_json(state, "alice", "guide", json!({ "topic": "authoring" })).await;
    let read_res = mcp_call_json(state, "alice", "read", json!({ "id": "dl:q-rubric" })).await;
    let started = mcp_call_json(
        state,
        "alice",
        "start_assessment",
        json!({ "id": "dl:opt-quiz" }),
    )
    .await;
    let attempt_id = started["result"]["structuredContent"]["result"]["attempt"]["id"]
        .as_str()
        .expect("attempt id");

    mcp_call_json(
        state,
        "alice",
        "record_answer",
        json!({ "attempt_id": attempt_id, "question_id": "dl:q-choice", "answer": "b" }),
    )
    .await;
    mcp_call_json(
        state,
        "alice",
        "record_answer",
        json!({ "attempt_id": attempt_id, "question_id": "dl:q-rubric", "answer": "Decoupled update." }),
    )
    .await;
    let submitted = mcp_call_json(
        state,
        "alice",
        "submit_assessment",
        json!({ "attempt_id": attempt_id }),
    )
    .await;
    let review = mcp_call_json(
        state,
        "alice",
        "start_review",
        json!({ "title": "Gap review", "limit": 4 }),
    )
    .await;

    assert_eq!(
        (
            guide_res["result"]["isError"].as_bool(),
            read_res.to_string().contains("model_answer"),
            submitted["result"]["structuredContent"]["result"]["questions"][0]
                .get("answer_key")
                .is_some(),
            review["result"]["structuredContent"]["result"]["attempt"]["mode"].as_str()
        ),
        (Some(false), false, true, Some("review"))
    );
}

#[tokio::test]
async fn domain_native_mcp_and_http_parity_vertical_slice() {
    let (_container, app) = setup_app().await;
    assert!(
        app.store
            .packages()
            .await
            .unwrap()
            .as_array()
            .unwrap()
            .is_empty()
    );

    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };

    author_initial_module_via_batch_and_single(&state).await;
    run_branch_and_activity_parity_checks(&state).await;
    run_assessment_and_guide_checks(&state).await;
    run_session_idempotency_checks(&state).await;

    let exported = state
        .app
        .store
        .export("deep-learning")
        .await
        .expect("export");
    assert_eq!(exported.entries.len(), 9);
}

async fn export_response(state: &LambdaState, encoding: &str) -> lambda_http::Response<Body> {
    let request = Request::builder()
        .uri("/api/packages/library")
        .header("authorization", make_bearer_jwt("alice"))
        .header("accept-encoding", encoding)
        .body(Body::Empty)
        .unwrap();
    handle_request(request, state).await.unwrap()
}

#[tokio::test]
async fn large_export_round_trips_within_the_alb_response_budget() {
    let (_container, app) = setup_app().await;
    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };
    let text = "An example with a quoted \"term\" and a line break.\n".repeat(12_000);
    for i in 1..=2 {
        let args = json!({
            "kind": "lesson", "id": format!("library:lesson-{i}"),
            "collection": "library", "title": "Example", "body": text
        });
        let author = Actor::authenticated("alice", Role::Author);
        state
            .app
            .execute(&author, "save_knowledge", args)
            .await
            .unwrap();
        if i == 1 {
            let small = export_response(&state, "identity").await;
            assert_eq!(small.status(), StatusCode::OK);
            assert!(matches!(small.body(), Body::Text(_)));
        }
    }
    let refused = export_response(&state, "gzip;q=0, identity").await;
    assert_eq!(refused.status(), StatusCode::NOT_ACCEPTABLE);
    let res = export_response(&state, "br, gzip;q=0.8").await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers()["content-encoding"], "gzip");
    assert_eq!(res.headers()["vary"], "Accept-Encoding");
    let Body::Binary(bytes) = res.body() else {
        panic!("expected gzip bytes");
    };
    assert!(base64::encoded_len(bytes.len(), true).unwrap() + 4096 < 1024 * 1024);
    let actual: Value = serde_json::from_reader(GzDecoder::new(bytes.as_slice())).unwrap();
    let expected = state.app.store.export("library").await.unwrap();
    assert_eq!(actual, serde_json::to_value(expected).unwrap());
}

async fn http_json(
    state: &LambdaState,
    method: &str,
    path: &str,
    auth_user: Option<&str>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(path);
    if let Some(sub) = auth_user {
        builder = builder.header("authorization", make_bearer_jwt(sub));
    }
    let req_body = match body {
        Some(v) => Body::Text(v.to_string()),
        None => Body::Empty,
    };
    let res = handle_request(builder.body(req_body).unwrap(), state)
        .await
        .unwrap();
    let status = res.status();
    let Body::Text(text) = res.body() else {
        panic!("expected json text response for {method} {path}");
    };
    (status, serde_json::from_str(text).unwrap())
}

async fn assert_learner_restrictions(state: &LambdaState) {
    let (orient_status, orient) = http_json(
        state,
        "POST",
        "/api/operations/orient",
        Some("bob"),
        Some(json!({})),
    )
    .await;
    let mut blocked_statuses = Vec::new();
    for (op, args) in [
        (
            "save_path",
            json!({ "id": "dl:path", "title": "Hijacked", "goal": "No", "primary": ["dl:opt"] }),
        ),
        (
            "save_knowledge",
            json!({ "id": "dl:new", "kind": "concept", "title": "No" }),
        ),
        (
            "save_branch",
            json!({ "path_id": "dl:path", "scope": "canonical", "branch_id": "b1", "title": "No", "topics": ["dl:opt"] }),
        ),
        ("batch_save", json!({ "items": [] })),
    ] {
        let (status, _) = http_json(
            state,
            "POST",
            &format!("/api/operations/{op}"),
            Some("bob"),
            Some(args),
        )
        .await;
        blocked_statuses.push(status);
    }
    let (export_status, _) = http_json(
        state,
        "GET",
        "/api/packages/deep-learning",
        Some("bob"),
        None,
    )
    .await;
    let (_, list_json) = http_json(
        state,
        "POST",
        "/mcp",
        Some("bob"),
        Some(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" })),
    )
    .await;
    let tool_names: Vec<&str> = list_json["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|t| t["name"].as_str())
        .collect();
    assert_eq!(
        (
            orient_status,
            orient["actor"]["role"].as_str(),
            orient["actor"]["can_author"].as_bool(),
            blocked_statuses.iter().all(|s| *s == StatusCode::FORBIDDEN),
            export_status,
            tool_names.contains(&"save_path"),
            tool_names.contains(&"save_note"),
        ),
        (
            StatusCode::OK,
            Some("learner"),
            Some(false),
            true,
            StatusCode::FORBIDDEN,
            false,
            true,
        )
    );
}

async fn assert_learner_personal_access(state: &LambdaState) {
    let (note_status, _) = http_json(
        state,
        "POST",
        "/api/operations/save_note",
        Some("bob"),
        Some(
            json!({ "kind": "note", "target_id": "dl:opt", "title": "Bob's note", "body": "My notes" }),
        ),
    )
    .await;
    let (act_status, _) = http_json(
        state,
        "POST",
        "/api/operations/record_activity",
        Some("bob"),
        Some(json!({ "id": "dl:opt", "event": "completed", "path_id": "dl:path" })),
    )
    .await;
    let (quiz_status, _) = http_json(
        state,
        "POST",
        "/api/operations/start_assessment",
        Some("bob"),
        Some(json!({ "id": "dl:opt-quiz" })),
    )
    .await;
    assert_eq!(
        (note_status, act_status, quiz_status),
        (StatusCode::OK, StatusCode::OK, StatusCode::OK)
    );
}

async fn assert_anonymous_boundaries(state: &LambdaState) {
    let (orient_status, orient) = http_json(
        state,
        "POST",
        "/api/public/operations/orient",
        None,
        Some(json!({})),
    )
    .await;
    let (forged_status, _) = http_json(
        state,
        "POST",
        "/api/public/operations/save_note",
        Some("alice"),
        Some(json!({ "kind": "note", "title": "Spoofed", "body": "Should fail" })),
    )
    .await;
    let (mcp_status, _) = http_json(
        state,
        "POST",
        "/mcp",
        None,
        Some(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" })),
    )
    .await;
    assert_eq!(
        (
            orient_status,
            orient["actor"]["authenticated"].as_bool(),
            orient["actor"]["role"].as_str(),
            orient["paths"].as_array().unwrap().len(),
            forged_status,
            mcp_status,
        ),
        (
            StatusCode::OK,
            Some(false),
            Some("anonymous"),
            1,
            StatusCode::UNAUTHORIZED,
            StatusCode::UNAUTHORIZED,
        )
    );
}

async fn assert_anonymous_local_practice(state: &LambdaState) {
    let attempts_before: i64 = sqlx::query_scalar("SELECT count(*) FROM assessment_attempts")
        .fetch_one(&state.app.store.pool)
        .await
        .unwrap();
    let (preview_status, preview) = http_json(
        state,
        "POST",
        "/api/public/operations/preview_assessment",
        None,
        Some(json!({ "id": "dl:opt-quiz" })),
    )
    .await;
    let (det_status, det) = http_json(
        state,
        "POST",
        "/api/public/operations/check_practice_answer",
        None,
        Some(json!({ "question_id": "dl:q-choice", "answer": "a" })),
    )
    .await;
    let (rubric_status, rubric) = http_json(
        state,
        "POST",
        "/api/public/operations/check_practice_answer",
        None,
        Some(json!({ "question_id": "dl:q-rubric", "answer": "My derivation" })),
    )
    .await;
    let attempts_after: i64 = sqlx::query_scalar("SELECT count(*) FROM assessment_attempts")
        .fetch_one(&state.app.store.pool)
        .await
        .unwrap();
    let preview_str = preview.to_string();
    assert_eq!(
        (
            preview_status,
            preview_str.contains("answer_key") || preview_str.contains("model_answer"),
            preview["questions"].as_array().unwrap().len(),
            det_status,
            det["evaluation"]["score"].as_f64(),
            det["answer_key"]["type"].as_str(),
            rubric_status,
            rubric["evaluation"].is_null(),
            rubric["answer_key"]["type"].as_str(),
            attempts_after - attempts_before,
        ),
        (
            StatusCode::OK,
            false,
            2,
            StatusCode::OK,
            Some(1.0),
            Some("choices"),
            StatusCode::OK,
            true,
            Some("rubric"),
            0,
        )
    );
}

#[tokio::test]
async fn multi_user_roles_and_anonymous_local_practice() {
    let (_container, app) = setup_app().await;
    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };
    author_initial_module_via_batch_and_single(&state).await;

    assert_learner_restrictions(&state).await;
    assert_learner_personal_access(&state).await;
    assert_anonymous_boundaries(&state).await;
    assert_anonymous_local_practice(&state).await;

    // Granting and revoking author_roles dynamically controls authoring permission.
    state
        .app
        .store
        .grant_author("carol", Some("alice"))
        .await
        .unwrap();
    let (granted_status, _) = http_json(
        &state,
        "POST",
        "/api/operations/save_knowledge",
        Some("carol"),
        Some(json!({ "id": "dl:carol-note", "kind": "concept", "title": "Carol Concept" })),
    )
    .await;
    assert_eq!(granted_status, StatusCode::OK);

    assert!(state.app.store.revoke_author("carol").await.unwrap());
    let (revoked_status, _) = http_json(
        &state,
        "POST",
        "/api/operations/save_knowledge",
        Some("carol"),
        Some(json!({ "id": "dl:carol-note-2", "kind": "concept", "title": "Blocked" })),
    )
    .await;
    assert_eq!(revoked_status, StatusCode::FORBIDDEN);
}
