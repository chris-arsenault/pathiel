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
            "collection": "library", "title": "Example", "body": text,
            "instructional_design": lesson_design(&[])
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
        ("batch_delete", json!({"items":[]})),
        (
            "delete_question_bank",
            json!({"collection":"deep-learning"}),
        ),
        ("search", json!({"kind":"question"})),
        ("delete_question", json!({})),
        ("delete_assessment", json!({})),
        ("delete_path", json!({"id":"dl:path"})),
        ("delete_topic", json!({"id":"dl:opt"})),
        ("delete_lesson", json!({"id":"dl:lesson"})),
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

/// A complete instructional design for a lesson that teaches `taught`.
fn lesson_design(taught: &[&str]) -> Value {
    let concepts: Vec<Value> = taught
        .iter()
        .map(|id| {
            json!({
                "concept_id": id,
                "entry_knowledge": "What the learner already has.",
                "conceptual_transition": "What changes in their model.",
                "motivation": "Why they need it.",
                "teaching_approach": "How it is shown.",
                "formal_treatment": "What is stated exactly.",
                "demonstration": "What they can then do.",
                "depth_boundary": "What is left for elsewhere."
            })
        })
        .collect();
    json!({"premise": "One understanding the lesson builds.", "concepts": concepts})
}

async fn author_op(state: &LambdaState, op: &str, args: Value) -> (StatusCode, Value) {
    http_json(
        state,
        "POST",
        &format!("/api/operations/{op}"),
        Some("alice"),
        Some(args),
    )
    .await
}

async fn unlink_quiz(state: &LambdaState) {
    let mut topic = state.app.store.get_doc("dl:opt").await.unwrap().1;
    let pathiel::domain::Content::Topic { assessments, .. } = &mut topic.data else {
        panic!()
    };
    assessments.clear();
    let mut pkg = state.app.store.export("deep-learning").await.unwrap();
    pkg.entries.retain(|entry| entry.document.id == topic.id);
    pkg.entries[0].document = topic;
    state.app.store.import(pkg).await.unwrap();
}

#[tokio::test]
async fn deletion_rejects_unauthorized_stale_or_referenced_content_atomically() {
    let (_container, app) = setup_app().await;
    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };
    author_initial_module_via_batch_and_single(&state).await;
    let item = json!({"id":"dl:q-choice","expected_revision":1});
    let quiz = json!({"id":"dl:opt-quiz","expected_revision":1});
    let anon = http_json(
        &state,
        "POST",
        "/api/public/operations/delete_question",
        Some("alice"),
        Some(item.clone()),
    )
    .await;
    assert_eq!(anon.0, StatusCode::UNAUTHORIZED);
    let denied = mcp_call_json(&state, "bob", "delete_question", item.clone()).await;
    assert_eq!(denied["result"]["structuredContent"]["code"], "forbidden");
    for payload in [
        json!({"id":"dl:q-choice","expected_revision":"1"}),
        json!({"id":"dl:q-choice","expected_revision":0}),
        json!({"id":"dl:q-choice","expected_revision":4294967297_i64}),
        quiz.clone(),
    ] {
        assert_eq!(
            author_op(&state, "delete_question", payload).await.0,
            StatusCode::BAD_REQUEST
        );
    }
    let blocked = author_op(&state, "delete_question", json!({"id":"dl:q-choice"})).await;
    assert_eq!(blocked.0, StatusCode::CONFLICT);
    assert_eq!(blocked.1["code"], "content_in_use");
    assert_eq!(blocked.1["references"][0]["source_id"], "dl:opt-quiz");
    let blocked = author_op(&state, "delete_assessment", quiz.clone()).await;
    assert_eq!(blocked.1["references"][0]["source_id"], "dl:opt");
    unlink_quiz(&state).await;
    let a = json!({"kind":"assessment","id":"dl:opt-quiz","expected_revision":1});
    for items in [
        json!([]),
        json!([a, a]),
        json!([a,{"kind":"concept","id":"dl:adamw","expected_revision":1}]),
    ] {
        assert_eq!(
            author_op(&state, "batch_delete", json!({"items":items}))
                .await
                .0,
            StatusCode::BAD_REQUEST
        );
    }
    let conflict = mcp_call_json(
        &state,
        "alice",
        "batch_delete",
        json!({"items":[a,{"kind":"question","id":"dl:q-choice","expected_revision":2}]}),
    )
    .await;
    assert_eq!(
        conflict["result"]["structuredContent"]["code"],
        "revision_conflict"
    );
    assert_eq!(
        conflict["result"]["structuredContent"]["current_revision"],
        1
    );
    assert_eq!(
        author_op(
            &state,
            "batch_delete",
            json!({"items":[a,{"kind":"question","id":"dl:missing","expected_revision":1}]})
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM content_deletions")
            .fetch_one(&state.app.store.pool)
            .await
            .unwrap(),
        0
    );
    let removed = mcp_call_json(
        &state,
        "alice",
        "delete_assessment",
        json!({"id":"dl:opt-quiz"}),
    )
    .await;
    assert_eq!(
        removed["result"]["structuredContent"]["result"]["deleted"],
        json!(["dl:opt-quiz"])
    );
    assert!(state.app.store.get_doc("dl:q-choice").await.is_ok());
    assert_eq!(
        author_op(&state, "delete_question", item.clone()).await.0,
        StatusCode::OK
    );
    assert_eq!(
        author_op(&state, "delete_question", item).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn batch_deletion_preserves_attempts_and_prevents_republication() {
    let (_container, app) = setup_app().await;
    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };
    author_initial_module_via_batch_and_single(&state).await;
    let store = &state.app.store;
    let before = store.export("deep-learning").await.unwrap();
    let attempt = store.start_attempt("bob", "dl:opt-quiz").await.unwrap();
    let attempt_id = serde_json::from_value(attempt["attempt"]["id"].clone()).unwrap();
    unlink_quiz(&state).await;
    let removed = mcp_call_json(
        &state,
        "alice",
        "batch_delete",
        json!({
            "rationale":"Replace bank","provider":"test","items":[
            {"kind":"question","id":"dl:q-choice","expected_revision":1},
            {"kind":"assessment","id":"dl:opt-quiz","expected_revision":1},
            {"kind":"question","id":"dl:q-rubric","expected_revision":1}
        ]}),
    )
    .await;
    assert_eq!(
        removed["result"]["structuredContent"]["result"]["changed"],
        3
    );
    assert!(!removed.to_string().contains("answer"));
    let audited: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM content_deletions
         WHERE revision = 1 AND provenance->>'actor' = 'alice'
           AND provenance->>'rationale' = 'Replace bank'
           AND provenance->>'kind' = 'batch_delete'",
    )
    .fetch_one(&store.pool)
    .await
    .unwrap();
    assert_eq!(audited, 3);
    for (op, args) in [
        ("read", json!({"id":"dl:q-choice"})),
        ("start_assessment", json!({"id":"dl:opt-quiz"})),
        ("preview_assessment", json!({"id":"dl:opt-quiz"})),
        ("start_review", json!({"target_ids":["dl:opt"]})),
        ("start_review", json!({"question_ids":["dl:q-choice"]})),
        (
            "check_practice_answer",
            json!({"question_id":"dl:q-choice","question_revision":1,"answer":"a"}),
        ),
    ] {
        assert_eq!(
            author_op(&state, op, args).await.0,
            StatusCode::NOT_FOUND,
            "{op}"
        );
    }
    assert_eq!(
        store.search("", Some("assessment"), None).await.unwrap(),
        json!([])
    );
    assert_eq!(
        store.export("deep-learning").await.unwrap().entries.len(),
        before.entries.len() - 3
    );
    assert_eq!(
        store.packages().await.unwrap()[0]["item_count"],
        before.entries.len() - 3
    );
    let relink = author_op(
        &state,
        "save_assessment",
        json!({"id":"dl:other","title":"Other","mode":"quiz","questions":["dl:q-choice"]}),
    )
    .await;
    assert_eq!(relink.1["code"], "unknown_reference");
    assert_eq!(
        store.import(before).await.unwrap_err().recovery_payload()["code"],
        "deleted_id"
    );
    let pending = store
        .answer("bob", attempt_id, "dl:q-choice", json!("a"))
        .await
        .unwrap();
    assert!(pending["questions"][0].get("answer_key").is_none());
    store
        .answer("bob", attempt_id, "dl:q-rubric", json!("Example"))
        .await
        .unwrap();
    let finished = store.submit("bob", attempt_id).await.unwrap();
    assert_eq!(finished["questions"][0]["evaluation"]["score"], 1.0);
    assert_eq!(finished["questions"][0]["revision"], 1);
    assert_eq!(finished["attempt"]["assessment_revision"], 1);
    assert!(finished["questions"][0].get("answer_key").is_some());
}

#[tokio::test]
async fn concurrent_link_and_deletion_cannot_leave_a_dangling_reference() {
    let (_container, app) = setup_app().await;
    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };
    author_initial_module_via_batch_and_single(&state).await;
    unlink_quiz(&state).await;
    let (link, delete) = tokio::join!(
        author_op(
            &state,
            "save_knowledge",
            json!({
                "kind":"article","id":"other:reading","collection":"other","title":"Reading",
                "body":"See [the quiz](pathiel:dl:opt-quiz)."
            })
        ),
        author_op(
            &state,
            "delete_assessment",
            json!({"id":"dl:opt-quiz","expected_revision":1})
        ),
    );
    let quiz_present = state.app.store.get_doc("dl:opt-quiz").await.is_ok();
    if link.0 == StatusCode::OK {
        assert!(quiz_present);
        assert_eq!(delete.1["code"], "content_in_use");
        assert_eq!(delete.1["references"][0]["source_id"], "other:reading");
    } else {
        assert_eq!(delete.0, StatusCode::OK);
        assert!(!quiz_present);
        assert_eq!(link.1["code"], "unknown_reference");
        assert!(state.app.store.get_doc("other:reading").await.is_err());
    }
}

async fn seeded_state() -> (
    testcontainers_modules::testcontainers::ContainerAsync<Postgres>,
    LambdaState,
) {
    let (container, app) = setup_app().await;
    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };
    author_initial_module_via_batch_and_single(&state).await;
    (container, state)
}

async fn mcp_result(state: &LambdaState, operation: &str, args: Value) -> Value {
    let response = mcp_call_json(state, "alice", operation, args).await;
    assert_eq!(response["result"]["isError"], false, "{response}");
    response["result"]["structuredContent"]["result"].clone()
}

#[tokio::test]
async fn only_the_owner_can_withdraw_curriculum_and_history_survives() {
    let (_container, state) = seeded_state().await;
    let store = &state.app.store;
    store.grant_author("carol", Some("alice")).await.unwrap();
    let orient = mcp_result(&state, "orient", json!({})).await;
    assert_eq!(orient["actor"]["role"], "admin");
    assert_eq!(orient["actor"]["can_author"], true);
    mcp_result(&state, "batch_save", json!({"items":[
        {"kind":"lesson","id":"dl:lesson","title":"Lesson","instructional_design":lesson_design(&[]),
         "assessments":["dl:opt-quiz"]},
        {"kind":"topic","id":"dl:topic","title":"Topic","materials":["dl:lesson"]},
        {"kind":"path","id":"dl:route","title":"Route","primary":["dl:topic"],"goal":"Study",
         "assessments":["dl:opt-quiz"]}
    ]})).await;
    mcp_result(
        &state,
        "record_activity",
        json!({"id":"dl:lesson","event":"completed","path_id":"dl:route"}),
    )
    .await;
    for (kind, id) in [
        ("path", "dl:route"),
        ("topic", "dl:topic"),
        ("lesson", "dl:lesson"),
    ] {
        let denied = http_json(
            &state,
            "POST",
            &format!("/api/operations/delete_{kind}"),
            Some("carol"),
            Some(json!({"id":id})),
        )
        .await;
        assert_eq!(denied.0, StatusCode::FORBIDDEN);
        let mixed = mcp_call_json(
            &state,
            "carol",
            "batch_delete",
            json!({"items":[
                {"kind":"assessment","id":"dl:opt-quiz"},{"kind":kind,"id":id}
            ]}),
        )
        .await;
        assert_eq!(mixed["result"]["structuredContent"]["code"], "forbidden");
    }
    let blocked = author_op(&state, "delete_lesson", json!({"id":"dl:lesson"})).await;
    assert_eq!(blocked.1["references"][0]["source_id"], "dl:topic");
    let stale = author_op(
        &state,
        "delete_path",
        json!({"id":"dl:route","expected_revision":2}),
    )
    .await;
    assert_eq!(stale.1["code"], "revision_conflict");
    let removed = mcp_result(
        &state,
        "delete_path",
        json!({"id":"dl:route","expected_revision":1}),
    )
    .await;
    assert_eq!(removed["deleted"], json!(["dl:route"]));
    assert_eq!(
        author_op(&state, "delete_topic", json!({"id":"dl:topic"}))
            .await
            .0,
        StatusCode::OK
    );
    mcp_result(&state, "delete_lesson", json!({"id":"dl:lesson"})).await;
    assert!(store.get_doc("dl:opt-quiz").await.is_ok());
    let orient = mcp_result(&state, "orient", json!({})).await;
    assert_eq!(orient["paths"].as_array().unwrap().len(), 1);
    assert_eq!(orient["recent_activity"][0]["item_id"], "dl:lesson");
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM content_deletions d
        JOIN content_revisions r ON r.item_id=d.item_id AND r.revision=d.revision
        WHERE d.provenance->>'actor'='alice' AND d.revision=1",
    )
    .fetch_one(&store.pool)
    .await
    .unwrap();
    assert_eq!(count, 3);
}

#[tokio::test]
async fn admin_batch_respects_surviving_references_and_only_withdraws_selected_items() {
    let (_container, state) = seeded_state().await;
    let items = json!({"items":[{"kind":"path","id":"dl:path"},{"kind":"topic","id":"dl:moe"}]});
    let blocked = author_op(&state, "batch_delete", items.clone()).await;
    assert_eq!(
        blocked.1["references"],
        json!([{"target_id":"dl:moe","source_id":"dl:moe-bias"}])
    );
    assert!(state.app.store.get_doc("dl:path").await.is_ok());
    mcp_result(
        &state,
        "save_knowledge",
        json!({"id":"dl:moe-bias","body":"No reference."}),
    )
    .await;
    assert_eq!(
        mcp_result(&state, "batch_delete", items).await["changed"],
        2
    );
    let blocked = author_op(&state, "delete_topic", json!({"id":"dl:opt"})).await;
    assert_eq!(blocked.1["references"][0]["source_id"], "dl:q-choice");
    for id in ["dl:opt", "dl:q-choice", "dl:opt-quiz"] {
        assert!(state.app.store.get_doc(id).await.is_ok());
    }
}

#[tokio::test]
async fn one_collection_request_withdraws_a_large_bank_and_preserves_history() {
    let (_container, state) = seeded_state().await;
    let store = &state.app.store;
    let attempt = store.start_attempt("bob", "dl:opt-quiz").await.unwrap();
    let attempt_id = serde_json::from_value(attempt["attempt"]["id"].clone()).unwrap();
    let mut items = Vec::new();
    for n in 0..765 {
        items.push(json!({
            "kind":"question","id":format!("dl:extra-{n}"),"title":"Test question",
            "prompt":"Test prompt","question_kind":"short_answer",
            "answer":{"type":"exact","accepted":["secret-key"]},
            "targets":[{"item_id":"dl:opt","dimension":"recall"}]
        }));
    }
    for n in 0..83 {
        items.push(json!({
            "kind":"assessment","id":format!("dl:quiz-{n}"),"title":"Test quiz",
            "mode":"quiz","questions":[format!("dl:extra-{n}")]
        }));
    }
    let saved = author_op(
        &state,
        "batch_save",
        json!({"collection":"deep-learning","items":items}),
    )
    .await;
    assert_eq!(saved.1["changed"], 848);
    let search = mcp_result(
        &state,
        "search",
        json!({"kind":"question","collection":"deep-learning","offset":600}),
    )
    .await;
    assert_eq!(search.as_array().unwrap().len(), 167);
    assert_eq!(search[0]["revision"], 1);
    assert!(!search.to_string().contains("secret-key"));
    let mut topic = serde_json::to_value(store.get_doc("dl:opt").await.unwrap().1).unwrap();
    topic["data"]["assessments"] = json!([]);
    let args = json!({"collection":"deep-learning"});
    let removed = mcp_result(&state, "delete_question_bank", args.clone()).await;
    assert_eq!(
        removed,
        json!({"collection":"deep-learning","questions":767,"assessments":84,"changed":851,"topics_updated":1})
    );
    let (rev, after) = store.get_doc("dl:opt").await.unwrap();
    assert_eq!(rev, 2);
    assert_eq!(serde_json::to_value(after).unwrap(), topic);
    assert_eq!(store.get_doc("dl:moe").await.unwrap().0, 1);
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM content_deletions WHERE provenance->>'actor'='alice' AND provenance->>'kind'='delete_question_bank'").fetch_one(&store.pool).await.unwrap();
    assert_eq!(count, 851);
    assert_eq!(
        author_op(&state, "delete_question_bank", args).await.1["changed"],
        0
    );
    assert_eq!(
        mcp_result(&state, "search", json!({"kind":"question"})).await,
        json!([])
    );
    store
        .answer("bob", attempt_id, "dl:q-choice", json!("a"))
        .await
        .unwrap();
    store
        .answer("bob", attempt_id, "dl:q-rubric", json!("An explanation"))
        .await
        .unwrap();
    let result = store.submit("bob", attempt_id).await.unwrap();
    assert_eq!(result["questions"][0]["evaluation"]["score"], 1.0);
}

#[tokio::test]
async fn bank_scope_is_exact_and_outside_references_roll_back_topic_edits() {
    let (_container, state) = seeded_state().await;
    for args in [
        json!({}),
        json!({"collection":""}),
        json!({"collection":"deep-learning","tag":"subset"}),
    ] {
        assert_eq!(
            author_op(&state, "delete_question_bank", args).await.0,
            StatusCode::BAD_REQUEST
        );
    }
    let args = json!({"collection":"deep-learning"});
    assert_eq!(
        mcp_call_json(&state, "bob", "delete_question_bank", args.clone()).await["result"]["structuredContent"]
            ["code"],
        "forbidden"
    );
    let mut article = json!({"kind":"article","collection":"other","id":"other:article","title":"Reference","body":"[check](pathiel:dl:opt-quiz)"});
    mcp_result(&state, "save_knowledge", article.clone()).await;
    let denied = author_op(&state, "delete_question_bank", args.clone()).await;
    assert_eq!(denied.1["code"], "content_in_use");
    assert_eq!(denied.1["references"][0]["source_id"], "other:article");
    assert_eq!(state.app.store.get_doc("dl:opt").await.unwrap().0, 1);
    assert!(state.app.store.get_doc("dl:opt-quiz").await.is_ok());
    article["body"] = json!("Unlinked");
    mcp_result(&state, "save_knowledge", article).await;
    mcp_result(
        &state,
        "save_question",
        json!({
            "id":"other:q","collection":"other","title":"Other","prompt":"Test",
            "question_kind":"short_answer","answer":{"type":"exact","accepted":["ok"]},
            "targets":[{"item_id":"dl:opt","dimension":"recall"}]
        }),
    )
    .await;
    assert_eq!(
        author_op(&state, "delete_question_bank", args).await.1["changed"],
        3
    );
    assert!(state.app.store.get_doc("other:q").await.is_ok());
    assert_eq!(
        mcp_result(
            &state,
            "batch_delete",
            json!({"items":[{"id":"other:q","kind":"question"}]})
        )
        .await["changed"],
        1
    );
}

#[tokio::test]
async fn edits_use_current_revision_unless_guarded_and_imports_remain_strict() {
    let (_container, state) = seeded_state().await;
    let item = json!({"id":"dl:adamw","title":"Revision two","kind":"concept","body":"Edited"});
    let edited = mcp_result(&state, "save_knowledge", item.clone()).await;
    assert_eq!(edited["saved"][0]["revision"], 2);
    let mut replacement = item.clone();
    replacement["title"] = json!("Revision three");
    for guard in [json!(1), Value::Null, json!(4294967298_i64), json!("2")] {
        let mut guarded = replacement.clone();
        guarded["expected_revision"] = guard.clone();
        let expected = if guard.is_null() || guard == 1 {
            StatusCode::CONFLICT
        } else {
            StatusCode::BAD_REQUEST
        };
        let other = json!({"kind":"concept","id":"dl:new","title":"Also rolled back"});
        let result = author_op(&state, "batch_save", json!({"items":[other,guarded]})).await;
        assert_eq!(result.0, expected);
        assert!(state.app.store.get_doc("dl:new").await.is_err());
        let result = author_op(&state, "save_knowledge", guarded).await;
        assert_eq!(result.0, expected);
    }
    let mut export = state.app.store.export("deep-learning").await.unwrap();
    assert_eq!(
        mcp_result(&state, "batch_save", json!({"items":[replacement]})).await["saved"][0]["revision"],
        3
    );
    assert!(state.app.store.import(export.clone()).await.is_err());
    for entry in &mut export.entries {
        entry.expected_revision = None;
    }
    assert!(state.app.store.import(export).await.is_err());
    let read = mcp_result(&state, "read", json!({"id":"dl:adamw"})).await;
    assert!(read.get("profile").is_none() && read["content"].get("provenance").is_none());
    let context = mcp_result(
        &state,
        "read",
        json!({"id":"dl:adamw","include_personal":true}),
    )
    .await;
    assert_eq!(context["content"]["provenance"]["actor"], "alice");
    assert!(context["profile"].is_object());
}

#[tokio::test]
async fn simple_observations_are_attributed_without_inventing_a_skill_or_mastery() {
    let (_container, state) = seeded_state().await;
    let session = mcp_result(
        &state,
        "record_session",
        json!({
            "title":"Discussion","evidence":[{"target_id":"dl:opt","detail":"Reviewed the example"}]
        }),
    )
    .await;
    let id = &session["evidence"][0];
    let profile = mcp_result(&state, "get_learner_profile", json!({})).await;
    assert_eq!(profile["understanding"][0]["dimension"], "general");
    assert_eq!(profile["understanding"][0]["state"], "familiar");
    assert_eq!(
        profile["evidence"][0]["source"]["kind"],
        "tutor_observation"
    );
    assert_eq!(profile["evidence"][0]["source"]["recorded_by"], "alice");
    let corrected = mcp_result(
        &state,
        "correct_evidence",
        json!({"supersedes_id":id,"detail":"Reviewed only the introduction"}),
    )
    .await;
    assert_eq!(corrected["dimension"], "general");
    assert_eq!(corrected["supersedes_id"], *id);
    let saved = author_op(&state, "record_session", json!({"title":"Study"})).await;
    assert_eq!(saved.0, StatusCode::OK);
    let sessions = mcp_result(&state, "list_sessions", json!({})).await;
    assert_eq!(sessions[0]["source"]["kind"], "self_report");
    let attempt = mcp_result(&state, "start_assessment", json!({"id":"dl:opt-quiz"})).await;
    let attempt_id = &attempt["attempt"]["id"];
    mcp_result(
        &state,
        "record_answer",
        json!({"attempt_id":attempt_id,"question_id":"dl:q-rubric","answer":"An explanation"}),
    )
    .await;
    mcp_result(
        &state,
        "record_answer",
        json!({"attempt_id":attempt_id,"question_id":"dl:q-choice","answer":"a"}),
    )
    .await;
    mcp_result(
        &state,
        "submit_assessment",
        json!({"attempt_id":attempt_id}),
    )
    .await;
    mcp_result(
        &state,
        "evaluate_answer",
        json!({
            "attempt_id":attempt_id,"question_id":"dl:q-rubric",
            "evaluation":{"score":0.9,"feedback":"Correct"}
        }),
    )
    .await;
    let profile = mcp_result(&state, "get_learner_profile", json!({})).await;
    assert_eq!(profile["evidence"][0]["source"]["kind"], "tutor_evaluation");
    assert_eq!(profile["understanding"][0]["state"], "demonstrated");
    mcp_result(
        &state,
        "evaluate_answer",
        json!({
            "attempt_id":attempt_id,"question_id":"dl:q-rubric",
            "evaluation":{"score":0.9,"feedback":"Self-graded","source":{"kind":"self_assessment"}}
        }),
    )
    .await;
    let profile = mcp_result(&state, "get_learner_profile", json!({})).await;
    assert_eq!(profile["evidence"][0]["source"]["kind"], "self_assessment");
    assert_eq!(profile["understanding"][0]["state"], "familiar");
}

#[tokio::test]
async fn targeted_question_edits_preserve_hidden_fields_and_validate_the_result() {
    let (_container, state) = seeded_state().await;
    let store = &state.app.store;
    let (_, mut expected) = store.get_doc("dl:q-choice").await.unwrap();
    expected.body = "Updated wording".into();
    let saved = mcp_result(
        &state,
        "save_question",
        json!({
            "id":"dl:q-choice","prompt":expected.body
        }),
    )
    .await;
    assert_eq!(saved["changed"], 1);
    assert!(!saved.to_string().contains("answer"));
    let (revision, actual) = store.get_doc("dl:q-choice").await.unwrap();
    assert_eq!(revision, 2);
    assert_eq!(json!(actual), json!(expected));
    let read = mcp_result(&state, "read", json!({"id":"dl:q-choice"})).await;
    let data = &read["content"]["document"]["data"];
    assert!(data.get("answer").is_none() && data.get("explanation").is_none());
    let rejected = author_op(
        &state,
        "batch_save",
        json!({"items":[
            {"id":"dl:opt","title":"Not published"},
            {"id":"dl:q-choice","choices":[{"id":"c","text":"third"},{"id":"d","text":"fourth"}]}
        ]}),
    )
    .await;
    assert_eq!(rejected.0, StatusCode::BAD_REQUEST);
    assert_eq!(store.get_doc("dl:opt").await.unwrap().0, 1);
    assert_eq!(store.get_doc("dl:q-choice").await.unwrap().0, 2);
    let mixed = mcp_result(
        &state,
        "batch_save",
        json!({"items":[
            {"id":"dl:q-choice","summary":"New summary"},
            {"id":"dl:term","kind":"term","title":"New term"},
            {"id":"dl:opt","materials":["dl:term"]},
            {"id":"dl:opt-quiz","title":"New title"},
            {"id":"dl:path","summary":"New path summary"}
        ]}),
    )
    .await;
    assert_eq!(mixed["changed"], 5);
    expected.summary = "New summary".into();
    assert_eq!(
        json!(store.get_doc("dl:q-choice").await.unwrap().1),
        json!(expected)
    );
    let topic = json!(store.get_doc("dl:opt").await.unwrap().1);
    assert_eq!(topic["data"]["assessments"], json!(["dl:opt-quiz"]));
    assert_eq!(topic["data"]["materials"], json!(["dl:term"]));
    assert_eq!(topic["data"]["objectives"][0]["id"], "obj-wd");
    assert_eq!(
        author_op(
            &state,
            "save_question",
            json!({"id":"dl:new","prompt":"Incomplete"})
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
async fn disjoint_edits_compose_and_explicit_clears_only_change_supplied_fields() {
    let (_container, state) = seeded_state().await;
    let (title, summary) = tokio::join!(
        author_op(
            &state,
            "save_knowledge",
            json!({"id":"dl:adamw","title":"Updated"})
        ),
        mcp_result(
            &state,
            "save_knowledge",
            json!({"id":"dl:adamw","summary":"Revised"})
        ),
    );
    assert_eq!(title.0, StatusCode::OK);
    assert_eq!(summary["changed"], 1);
    let (revision, doc) = state.app.store.get_doc("dl:adamw").await.unwrap();
    assert_eq!(revision, 3);
    assert_eq!(
        (doc.title.as_str(), doc.summary.as_str()),
        ("Updated", "Revised")
    );
    assert!(!doc.body.is_empty());
    let result = mcp_result(
        &state,
        "save_knowledge",
        json!({"id":"dl:adamw","title":"Updated"}),
    )
    .await;
    assert_eq!(result["unchanged"], 1);
    let stale = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:adamw","title":"Stale","expected_revision":2}),
    )
    .await;
    assert_eq!(stale.1["code"], "revision_conflict");
    mcp_result(
        &state,
        "save_topic",
        json!({"id":"dl:moe","links":[{"relation":"related","target_id":"dl:adamw"}]}),
    )
    .await;
    assert_eq!(
        state
            .app
            .store
            .get_doc("dl:moe")
            .await
            .unwrap()
            .1
            .links
            .len(),
        2
    );
    mcp_result(
        &state,
        "save_topic",
        json!({"id":"dl:moe","prerequisites":[],"tags":[],"summary":""}),
    )
    .await;
    let doc = state.app.store.get_doc("dl:moe").await.unwrap().1;
    assert_eq!(doc.links.len(), 1);
    assert_eq!(doc.links[0].target_id, "dl:adamw");
    assert!(doc.tags.is_empty() && doc.summary.is_empty());
    assert_eq!(doc.title, "Mixture of Experts");
}

#[tokio::test]
async fn targeted_branch_edits_keep_anchors_and_topics_in_each_scope() {
    let (_container, state) = seeded_state().await;
    mcp_result(
        &state,
        "save_topic",
        json!({"id":"dl:side","title":"Side topic"}),
    )
    .await;
    for scope in ["personal", "canonical"] {
        mcp_result(
            &state,
            "save_branch",
            json!({
                "scope":scope,"path_id":"dl:path","branch_id":scope,"title":"Original",
                "from_topic":"dl:opt","topics":["dl:side"]
            }),
        )
        .await;
        let edited = mcp_result(
            &state,
            "save_branch",
            json!({
                "scope":scope,"path_id":"dl:path","branch_id":scope,"title":"Edited"
            }),
        )
        .await;
        assert_eq!(edited["branch"]["topics"], json!(["dl:side"]));
        assert_eq!(edited["branch"]["from_topic"], "dl:opt");
        let cleared = mcp_result(
            &state,
            "save_branch",
            json!({
                "scope":scope,"path_id":"dl:path","branch_id":scope,"from_topic":null
            }),
        )
        .await;
        assert_eq!(cleared["branch"]["title"], "Edited");
        assert!(cleared["branch"]["from_topic"].is_null());
    }
}

fn drawn_ids(form: &Value) -> Vec<&str> {
    form["questions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|q| {
            let data = &q["question"]["data"];
            assert!(data.get("answer").is_none() && data.get("explanation").is_none());
            q["question"]["id"].as_str().unwrap()
        })
        .collect()
}

fn bank_question(id: &str, difficulty: &str) -> Value {
    json!({"id":id,"kind":"question","title":id,"prompt":"Prompt","question_kind":"short_answer",
        "answer":{"type":"exact","accepted":["secret"]},"explanation":"Hidden explanation",
        "tags":["unit","member"],"difficulty":difficulty,
        "targets":[{"item_id":"dl:opt","objective_id":"obj-wd","dimension":"application"}]})
}

#[tokio::test]
async fn draw_rules_are_patchable_and_attempts_keep_their_original_form() {
    let (_container, state) = seeded_state().await;
    let old = mcp_result(&state, "start_assessment", json!({"id":"dl:opt-quiz"})).await;
    assert_eq!(drawn_ids(&old), ["dl:q-choice", "dl:q-rubric"]);
    mcp_result(
        &state,
        "save_question",
        json!({"id":"dl:q-choice","difficulty":"expert","tags":["unit","member"]}),
    )
    .await;
    mcp_result(&state,"batch_save",json!({"collection":"deep-learning","items":[
        bank_question("dl:easy","foundational"),bank_question("dl:hard","advanced"),
        {"id":"dl:q-rubric","difficulty":"intermediate","tags":["unit"]},
        {"id":"dl:opt-quiz","questions":["dl:q-choice"],"draws":[
            {"count":1,"tags":["unit","member"]},
            {"count":1,"difficulty":"advanced","target_id":"dl:opt","objective_id":"obj-wd","dimension":"application"},
            {"count":1,"difficulty":"intermediate","dimension":"derivation"}
        ]}
    ]})).await;
    let found = mcp_result(
        &state,
        "search",
        json!({"kind":"question","tag":"unit","difficulty":"expert"}),
    )
    .await;
    assert_eq!(found.as_array().unwrap().len(), 1);
    assert_eq!(found[0]["id"], "dl:q-choice");
    assert_eq!(found[0]["difficulty"], "expert");
    assert_eq!(found[0]["tags"], json!(["unit", "member"]));
    assert!(found[0].get("answer").is_none());
    let args = json!({"id":"dl:opt-quiz"});
    let form = mcp_result(&state, "start_assessment", args.clone()).await;
    let preview = author_op(&state, "preview_assessment", args.clone())
        .await
        .1;
    assert_eq!(
        drawn_ids(&form),
        ["dl:q-choice", "dl:easy", "dl:hard", "dl:q-rubric"]
    );
    assert_eq!(drawn_ids(&preview), drawn_ids(&form));
    assert_eq!(form["questions"][0]["revision"], 2);
    let patched = mcp_result(
        &state,
        "save_assessment",
        json!({"id":"dl:opt-quiz","shuffle":true}),
    )
    .await;
    assert_eq!(patched["changed"], 1);
    let reread = mcp_result(&state, "read", args.clone()).await;
    assert_eq!(
        reread["content"]["document"]["data"]["draws"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert_eq!(reread["content"]["document"]["data"]["shuffle"], true);
    mcp_result(
        &state,
        "save_question",
        json!({"id":"dl:hard","difficulty":null}),
    )
    .await;
    let blocked = mcp_call_json(&state, "alice", "start_assessment", args).await;
    assert_eq!(
        blocked["result"]["structuredContent"]["code"],
        "insufficient_questions"
    );
    assert_eq!(blocked["result"]["structuredContent"]["draw"], 2);
    assert_eq!(
        state
            .app
            .store
            .attempts("alice")
            .await
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        2
    );
    for previous in [old, form] {
        let resumed = mcp_result(
            &state,
            "get_attempt",
            json!({"attempt_id":previous["attempt"]["id"]}),
        )
        .await;
        assert_eq!(previous, resumed);
    }
}

#[tokio::test]
async fn dynamic_draws_use_the_live_bank_with_explicit_pool_and_review_options() {
    let (_container, state) = seeded_state().await;
    mcp_result(
        &state,
        "batch_save",
        json!({"collection":"deep-learning","items":[
            bank_question("dl:first","intermediate"),bank_question("dl:second","intermediate"),
            {"id":"dl:draw","kind":"assessment","title":"One question","mode":"practice",
              "draws":[{"count":1,"tags":["unit"],"selection":"review"}]}
        ]}),
    )
    .await;
    let mut outside = bank_question("other:q", "expert");
    outside["collection"] = json!("outside");
    mcp_result(&state, "save_question", outside).await;
    let args = json!({"id":"dl:draw"});
    let first = mcp_result(&state, "start_assessment", args.clone()).await;
    let id = drawn_ids(&first)[0];
    assert!(matches!(id, "dl:first" | "dl:second"));
    mcp_result(
        &state,
        "record_answer",
        json!({"attempt_id":first["attempt"]["id"],"question_id":id,"answer":"secret"}),
    )
    .await;
    let next = mcp_result(&state, "start_assessment", args.clone()).await;
    assert_ne!(drawn_ids(&next), drawn_ids(&first));
    mcp_result(&state,"record_answer",json!({"attempt_id":next["attempt"]["id"],"question_id":drawn_ids(&next)[0],"answer":"wrong"})).await;
    let weak = mcp_result(&state, "start_assessment", args.clone()).await;
    assert_eq!(drawn_ids(&weak), drawn_ids(&next));
    mcp_result(
        &state,
        "save_assessment",
        json!({"id":"dl:draw","draws":[{"count":1,"difficulty":"expert"}]}),
    )
    .await;
    assert_eq!(
        author_op(&state, "preview_assessment", args.clone())
            .await
            .1["code"],
        "insufficient_questions"
    );
    mcp_result(
        &state,
        "save_question",
        bank_question("dl:future", "expert"),
    )
    .await;
    let preview = author_op(&state, "preview_assessment", args.clone())
        .await
        .1;
    assert_eq!(drawn_ids(&preview), ["dl:future"]);
    mcp_result(
        &state,
        "save_assessment",
        json!({"id":"dl:draw","draws":[{"count":1,"question_ids":["other:q"]}]}),
    )
    .await;
    assert_eq!(
        drawn_ids(&mcp_result(&state, "start_assessment", args).await),
        ["other:q"]
    );
    assert_eq!(
        author_op(&state, "delete_question", json!({"id":"other:q"}))
            .await
            .1["code"],
        "content_in_use"
    );
}

#[tokio::test]
async fn invalid_attributes_and_draw_filters_reject_the_batch_without_changing_questions() {
    let (_container, state) = seeded_state().await;
    for invalid in [
        json!({"count":0}),
        json!({"count":1,"difficulty":"impossible"}),
        json!({"count":1,"target_id":"dl:opt","objective_id":"missing"}),
        json!({"count":1,"objective_id":"obj-wd"}),
        json!({"count":1,"tag":"misspelled"}),
        json!({"count":1,"question_ids":["dl:opt"]}),
    ] {
        let (status, _) = author_op(
            &state,
            "batch_save",
            json!({"items":[
                {"id":"dl:q-choice","difficulty":"foundational"},
                {"id":"dl:opt-quiz","draws":[invalid]}
            ]}),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{invalid}");
    }
    assert_eq!(
        author_op(
            &state,
            "save_question",
            json!({"id":"dl:q-choice","difficulty":9})
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(state.app.store.get_doc("dl:q-choice").await.unwrap().0, 1);
}

#[tokio::test]
async fn blind_review_is_discoverable_before_loading_learner_context() {
    let (_container, state) = seeded_state().await;
    let (_, init) = http_json(
        &state,
        "POST",
        "/mcp",
        Some("alice"),
        Some(json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}})),
    )
    .await;
    let instructions = init["result"]["instructions"].as_str().unwrap();
    assert!(
        instructions
            .split("orient()")
            .next()
            .unwrap()
            .contains("guide(topic='blind_review')")
    );

    assert!(instructions.contains("get_question_reviews"));
    let authoring = mcp_result(&state, "guide", json!({"topic":"authoring"})).await;
    assert!(
        authoring["question_reviews"]
            .as_str()
            .unwrap()
            .contains("get_question_reviews")
    );
    let review = mcp_result(&state, "guide", json!({"topic":"blind_review"})).await;
    let steps = review["steps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|step| step.as_str().unwrap())
        .collect::<Vec<_>>()
        .join("\n");
    let assessments = mcp_result(&state, "guide", json!({"topic":"assessments"})).await;
    assert_eq!(assessments["blind_review"], steps);
    let mut remaining = steps.as_str();
    for milestone in [
        "fresh conversation",
        "include_choices=false",
        "cover-the-options",
        "independent answer",
        "include_choices=true",
        "exactly one answer",
        "entire bank before requesting any keys",
        "include_answers=true",
        "Investigate disagreements",
        "majority vote",
        "get_question_reviews",
        "submit_question_review",
    ] {
        remaining = remaining
            .split_once(milestone)
            .unwrap_or_else(|| panic!("missing or out of order: {milestone}"))
            .1;
    }
}

#[tokio::test]
async fn authors_can_read_questions_blind_then_compare_keys_without_a_learner_attempt() {
    let (_container, state) = seeded_state().await;
    let bank = json!({"collection":"deep-learning","target_id":"dl:opt","include_choices":false});
    let prompts = mcp_result(&state, "read_questions", bank).await;
    assert_eq!(prompts.as_array().unwrap().len(), 2);
    assert_eq!(prompts[0]["id"], "dl:q-choice");
    assert!(prompts[0]["prompt"].is_string());
    assert!(prompts[0].get("choices").is_none());
    let mut args = json!({"question_ids":["dl:q-rubric","dl:q-choice"]});
    let blind = mcp_result(&state, "read_questions", args.clone()).await;
    assert_eq!(blind[0]["id"], "dl:q-rubric");
    assert_eq!(blind[1]["choices"].as_array().unwrap().len(), 2);
    for question in blind.as_array().unwrap() {
        assert!(question.get("answer").is_none());
        assert!(question.get("explanation").is_none());
        assert!(question.get("targets").is_none());
    }
    args["include_answers"] = json!(true);
    let full = mcp_result(&state, "read_questions", args.clone()).await;
    assert_eq!(full[1]["revision"], blind[1]["revision"]);
    assert_eq!(full[1]["answer"]["ids"], json!(["a"]));
    assert!(full[0]["answer"]["model_answer"].is_string());
    assert!(full[0]["explanation"].is_string());
    assert_eq!(
        author_op(&state, "read_questions", args.clone()).await.1,
        full
    );
    let denied = mcp_call_json(&state, "bob", "read_questions", args.clone()).await;
    assert_eq!(denied["result"]["structuredContent"]["code"], "forbidden");
    let public = http_json(
        &state,
        "POST",
        "/api/public/operations/read_questions",
        Some("alice"),
        Some(args.clone()),
    )
    .await;
    assert_eq!(public.0, StatusCode::UNAUTHORIZED);
    args["include_answers"] = json!(false);
    assert_eq!(mcp_result(&state, "read_questions", args).await, blind);
    let read = mcp_result(&state, "read", json!({"id":"dl:q-choice"})).await;
    assert!(read["content"]["document"]["data"].get("answer").is_none());
    assert_eq!(
        mcp_result(&state, "list_attempts", json!({})).await,
        json!([])
    );
}

#[tokio::test]
async fn question_reviews_preserve_batch_context_and_historical_targets_across_authors() {
    let (_container, state) = seeded_state().await;
    let mut outside = bank_question("other:q", "expert");
    outside["collection"] = json!("outside");
    mcp_result(&state, "save_question", outside).await;

    let bank = json!({"question_ids":["other:q","dl:q-choice"],"include_choices":false});
    let prompts = mcp_result(&state, "read_questions", bank.clone()).await;
    let profile = mcp_result(&state, "get_learner_profile", json!({})).await;
    let review = json!({
        "reviewer":"Independent reader",
        "notes":"Add coverage for boundary cases.",
        "items":[
            {"question_id":"dl:q-choice","revision":1,"disposition":"accept","notes":"Only A works."},
            {"question_id":"other:q","revision":1,"disposition":"revise","notes":"State assumptions."}
        ]
    });
    let saved = mcp_result(&state, "submit_question_review", review.clone()).await;
    assert_eq!(saved["count"], 2);
    assert!(saved["review_id"].is_string());
    assert_eq!(mcp_result(&state, "read_questions", bank).await, prompts);
    assert_eq!(
        mcp_result(&state, "get_learner_profile", json!({})).await,
        profile
    );
    for operation in ["list_attempts", "list_notes"] {
        assert_eq!(mcp_result(&state, operation, json!({})).await, json!([]));
    }
    let exported = state.app.store.export("deep-learning").await.unwrap();
    assert!(
        !serde_json::to_string(&exported)
            .unwrap()
            .contains("Only A works.")
    );

    mcp_result(
        &state,
        "save_question",
        json!({"id":"dl:q-choice","targets":[{"item_id":"dl:adamw","dimension":"application"}]}),
    )
    .await;
    state.app.store.grant_author("bob", None).await.unwrap();
    let filters = json!({"target_id":"dl:opt","collection":"deep-learning"});
    let response = mcp_call_json(&state, "bob", "get_question_reviews", filters.clone()).await;
    let history = &response["result"]["structuredContent"]["result"];
    assert_eq!(history.as_array().unwrap().len(), 1);
    let batch = &history[0];
    assert_eq!(batch["review_id"], saved["review_id"]);
    assert_eq!(batch["author_id"], "alice");
    assert_eq!(batch["reviewer"], review["reviewer"]);
    assert_eq!(batch["notes"], review["notes"]);
    assert_eq!(batch["items"].as_array().unwrap().len(), 1);
    let finding = &batch["items"][0];
    assert_eq!(finding["question_id"], "dl:q-choice");
    assert_eq!(finding["revision"], 1);
    assert_eq!(finding["current_revision"], 2);
    assert_eq!(finding["targets"][0]["item_id"], "dl:opt");
    assert_eq!(finding["notes"], "Only A works.");
    assert_eq!(finding["disposition"], "accept");
    assert_eq!(
        author_op(&state, "get_question_reviews", filters).await.1,
        *history
    );
    assert_eq!(
        mcp_result(
            &state,
            "get_question_reviews",
            json!({"target_id":"dl:adamw"})
        )
        .await,
        json!([])
    );
    let by_id = json!({"review_id":saved["review_id"]});
    let all = mcp_result(&state, "get_question_reviews", by_id).await;
    assert_eq!(all[0]["items"].as_array().unwrap().len(), 2);
    let page = mcp_result(
        &state,
        "get_question_reviews",
        json!({"limit":1,"offset":1}),
    )
    .await;
    assert_eq!(page[0]["items"][0], all[0]["items"][1]);
    assert_eq!(page[0]["notes"], review["notes"]);
    let second = author_op(&state,"submit_question_review",json!({"items":[
        {"question_id":"dl:q-choice","revision":2,"disposition":"reject","notes":"Wrong target."}
    ]})).await;
    assert_eq!(second.0, StatusCode::OK);
    let versions = mcp_result(
        &state,
        "get_question_reviews",
        json!({"question_ids":["dl:q-choice"]}),
    )
    .await;
    assert_eq!(versions[0]["review_id"], second.1["review_id"]);
    assert_eq!(versions[1], *batch);
    mcp_result(&state, "delete_question", json!({"id":"other:q"})).await;
    let withdrawn = mcp_result(
        &state,
        "get_question_reviews",
        json!({"collection":"outside"}),
    )
    .await;
    assert_eq!(withdrawn[0]["items"][0]["notes"], "State assumptions.");
    assert!(withdrawn[0]["items"][0]["current_revision"].is_null());
}

#[tokio::test]
async fn question_reviews_require_authors_and_reject_invalid_batches_atomically() {
    let (_container, state) = seeded_state().await;
    let valid =
        json!({"question_id":"dl:q-choice","revision":1,"disposition":"accept","notes":"Clear."});
    for (op, args) in [
        ("submit_question_review", json!({"items":[valid]})),
        ("get_question_reviews", json!({})),
    ] {
        let denied = mcp_call_json(&state, "bob", op, args.clone()).await;
        assert_eq!(denied["result"]["structuredContent"]["code"], "forbidden");
        let public = http_json(
            &state,
            "POST",
            &format!("/api/public/operations/{op}"),
            Some("alice"),
            Some(args),
        )
        .await;
        assert_eq!(public.0, StatusCode::UNAUTHORIZED);
    }
    for invalid in [
        json!({"question_id":"dl:opt","revision":1,"disposition":"revise","notes":"Topic."}),
        json!({"question_id":"dl:q-rubric","revision":99,"disposition":"revise","notes":"Missing."}),
        json!({"question_id":"dl:q-rubric","revision":1,"disposition":"maybe","notes":"Unsure."}),
        json!({"question_id":"dl:q-rubric","revision":1,"disposition":"reject","notes":"  "}),
        valid.clone(),
    ] {
        let response = author_op(
            &state,
            "submit_question_review",
            json!({"items":[valid,invalid]}),
        )
        .await;
        assert_eq!(response.0, StatusCode::BAD_REQUEST, "{response:?}");
    }
    assert_eq!(
        mcp_result(&state, "get_question_reviews", json!({})).await,
        json!([])
    );
    let headers: i64 = sqlx::query_scalar("SELECT count(*) FROM question_reviews")
        .fetch_one(&state.app.store.pool)
        .await
        .unwrap();
    assert_eq!(headers, 0);
}

#[tokio::test]
async fn widgets_compile_persist_survive_failed_edits_and_enforce_references_over_mcp_and_http() {
    let (_container, state) = seeded_state().await;

    let widget_guide = mcp_result(&state, "guide", json!({"topic":"widgets"})).await;
    assert_eq!(widget_guide["topic"], "widgets");
    assert!(widget_guide["runtime_v1"]["allowed_imports"]["@pathiel/widget"].is_object());
    assert!(!widget_guide.to_string().contains("WidgetFrame"));

    let sdk_guide = mcp_result(&state, "guide", json!({"topic":"widget_sdk"})).await;
    assert_eq!(sdk_guide["topic"], "widget_sdk");
    assert!(
        sdk_guide["typescript_declarations"]
            .as_str()
            .unwrap()
            .contains("export interface Plot2DProps")
    );

    let check_bad_sdk_prop = mcp_result(
        &state,
        "check_widget",
        json!({"source":"import { Plot2D } from '@pathiel/widget'; export default function W() { return <Plot2D data={[]} />; }"}),
    )
    .await;
    assert_eq!(check_bad_sdk_prop["ok"], false);
    assert!(
        check_bad_sdk_prop["diagnostics"]
            .as_array()
            .unwrap()
            .iter()
            .any(|d| d["code"] == "unknown_widget_prop")
    );

    let valid_source = r#"
import { useState } from "react";
import { Slider, Metric, Plot2D, linspace } from "@pathiel/widget";

interface LabProps {
  props?: { curvature?: number; lr?: number };
}

export default function QuadLab({ props }: LabProps) {
  const [lr, setLr] = useState<number>(props?.lr ?? 0.5);
  const curvature = props?.curvature ?? 2.0;
  let steps = 0;
  for (let i = 0; i < 10; i++) {
    steps += 1;
  }
  const xs = linspace(-2, 2, 21);
  const series = [{ id: "f", points: xs.map((x) => ({ x, y: 0.5 * curvature * x * x })) }];
  return (
    <div>
      <Slider label="LR" min={0.05} max={1.2} step={0.05} value={lr} onChange={setLr} />
      <Metric label="Steps" value={steps} />
      <Plot2D series={series} />
    </div>
  );
}
"#;

    let check_ok = mcp_result(&state, "check_widget", json!({"source": valid_source})).await;
    assert_eq!(check_ok["ok"], true);
    assert_eq!(check_ok["runtime"], "v1");
    assert!(check_ok["build_hash"].is_string());
    assert!(check_ok["byte_size"].as_u64().unwrap() > 0);

    let check_bad_import = mcp_result(
        &state,
        "check_widget",
        json!({"source":"import x from 'evil-pkg'; export default function W() { return <div>{x}</div>; }"}),
    )
    .await;
    assert_eq!(check_bad_import["ok"], false);
    assert_eq!(
        check_bad_import["diagnostics"][0]["code"],
        "disallowed_import"
    );

    let check_bad_api = mcp_result(
        &state,
        "check_widget",
        json!({"source":"export default function W() { fetch('https://x.test'); return <div />; }"}),
    )
    .await;
    assert_eq!(check_bad_api["ok"], false);
    assert_eq!(check_bad_api["diagnostics"][0]["code"], "forbidden_api");

    let denied = mcp_call_json(
        &state,
        "bob",
        "check_widget",
        json!({"source": valid_source}),
    )
    .await;
    assert_eq!(denied["result"]["structuredContent"]["code"], "forbidden");

    // Publish the reusable widget through MCP.
    let saved_widget = mcp_result(
        &state,
        "save_widget",
        json!({
            "id": "dl:quad-lab",
            "title": "Quadratic optimizer lab",
            "summary": "Reusable parameter explorer for quadratic updates",
            "source": valid_source,
            "default_props": { "curvature": 2.0, "lr": 0.5 },
            "props_schema": { "type": "object" },
            "fallback": "Update multiplier m = 1 - eta * lambda determines convergence.",
            "tags": ["interactive", "optimization"]
        }),
    )
    .await;
    assert_eq!(saved_widget["saved"][0]["revision"], 1);
    let rev1_hash = saved_widget["saved"][0]["build_hash"]
        .as_str()
        .unwrap()
        .to_owned();

    // Learner & anonymous public API can load the compiled ESM build with loop guards injected.
    let build = mcp_result(&state, "get_widget_build", json!({"id": "dl:quad-lab"})).await;
    assert_eq!(build["revision"], 1);
    assert_eq!(build["build_hash"], rev1_hash);
    let bundle = build["bundle_js"].as_str().unwrap();
    assert!(!bundle.contains("interface LabProps"));
    assert!(bundle.contains("__pathielTick()"));
    assert!(bundle.contains("react/jsx-runtime"));

    let (pub_status, pub_build) = http_json(
        &state,
        "POST",
        "/api/public/operations/get_widget_build",
        None,
        Some(json!({"id": "dl:quad-lab"})),
    )
    .await;
    assert_eq!(pub_status, StatusCode::OK);
    assert_eq!(pub_build["build_hash"], rev1_hash);

    // Failed edit must return structured diagnostics and leave live revision 1 intact.
    let failed_edit = author_op(
        &state,
        "save_widget",
        json!({
            "id": "dl:quad-lab",
            "source": "import bad from 'axios'; export default function Broken() { return <div />; }"
        }),
    )
    .await;
    assert_eq!(failed_edit.0, StatusCode::BAD_REQUEST);
    assert_eq!(failed_edit.1["code"], "widget_compile_error");
    assert_eq!(failed_edit.1["diagnostics"][0]["code"], "disallowed_import");

    let still_live = mcp_result(&state, "get_widget_build", json!({"id": "dl:quad-lab"})).await;
    assert_eq!(still_live["revision"], 1);
    assert_eq!(still_live["build_hash"], rev1_hash);

    // Reuse the same widget across two distinct interactive lessons with different embed props,
    // advisory progressive disclosure, attached lesson assessment, and tags.
    let batch = mcp_result(
        &state,
        "batch_save",
        json!({
            "items": [
                {
                    "id": "dl:oscillation-lesson",
                    "kind": "lesson",
                    "title": "Oscillatory convergence",
                    "summary": "Explore sign changes vs contraction",
                    "tags": ["interactive", "microlearning"],
                    "assessments": ["dl:opt-quiz"],
                    "instructional_design": lesson_design(&[]),
                    "body": "Predict first.\n\n```widget\n{\"id\":\"dl:quad-lab\",\"props\":{\"lr\":0.9,\"curvature\":2.0},\"height\":360}\n```\n\n:::reveal Multiplier\n$m = 1 - \\eta\\lambda$\n:::\n"
                },
                {
                    "id": "dl:conditioning-lesson",
                    "kind": "lesson",
                    "title": "Curvature and step limits",
                    "summary": "Same widget with steeper curvature",
                    "tags": ["interactive"],
                    "instructional_design": lesson_design(&[]),
                    "body": "```widget\n{\"id\":\"dl:quad-lab\",\"props\":{\"lr\":0.3,\"curvature\":6.0}}\n```"
                },
                {
                    "id": "dl:opt",
                    "materials": ["dl:oscillation-lesson", "dl:conditioning-lesson"]
                }
            ]
        }),
    )
    .await;
    assert_eq!(batch["changed"], 3);

    // Topic read includes tags on related materials for tag-based display separation.
    let topic_read = mcp_result(
        &state,
        "read",
        json!({"id": "dl:opt", "include_personal": true}),
    )
    .await;
    let osc_rel = topic_read["related"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == "dl:oscillation-lesson")
        .expect("lesson in topic related");
    assert_eq!(osc_rel["tags"], json!(["interactive", "microlearning"]));

    // Widget backlinks track both embedding lessons with relation='embeds'.
    let widget_read = mcp_result(&state, "read", json!({"id": "dl:quad-lab"})).await;
    let backlinks = widget_read["content"]["backlinks"].as_array().unwrap();
    assert_eq!(backlinks.len(), 2);
    assert!(backlinks.iter().all(|b| b["relation"] == "embeds"));

    // Deleting a referenced widget is blocked with content_in_use.
    let blocked = author_op(&state, "delete_widget", json!({"id": "dl:quad-lab"})).await;
    assert_eq!(blocked.0, StatusCode::CONFLICT);
    assert_eq!(blocked.1["code"], "content_in_use");

    // Activity on an interactive lesson creates no evaluated mastery evidence.
    mcp_call_json(
        &state,
        "bob",
        "record_activity",
        json!({"id": "dl:oscillation-lesson", "event": "completed"}),
    )
    .await;
    let bob_profile = mcp_call_json(&state, "bob", "get_learner_profile", json!({})).await;
    let profile_res = &bob_profile["result"]["structuredContent"]["result"];
    assert_eq!(profile_res["understanding"], json!([]));
    assert_eq!(profile_res["evidence"], json!([]));

    // delete_question_bank unlinks assessments from both topics AND lessons cleanly.
    let bank_removed = mcp_result(
        &state,
        "delete_question_bank",
        json!({"collection": "deep-learning"}),
    )
    .await;
    assert_eq!(bank_removed["topics_updated"], 1);
    assert_eq!(bank_removed["lessons_updated"], 1);
    let (_, lesson_after) = state
        .app
        .store
        .get_doc("dl:oscillation-lesson")
        .await
        .unwrap();
    let pathiel::domain::Content::Lesson { assessments, .. } = lesson_after.data else {
        panic!("expected lesson");
    };
    assert!(assessments.is_empty());

    // Unlink widget embeds, then delete_widget succeeds cleanly while preserving revision history.
    mcp_result(
        &state,
        "batch_save",
        json!({
            "items": [
                {"id": "dl:oscillation-lesson", "body": "Text only"},
                {"id": "dl:conditioning-lesson", "body": "Text only"}
            ]
        }),
    )
    .await;
    let deleted_widget = mcp_result(&state, "delete_widget", json!({"id": "dl:quad-lab"})).await;
    assert_eq!(deleted_widget["changed"], 1);
    assert_eq!(deleted_widget["deleted"], json!(["dl:quad-lab"]));
    let missing_build = author_op(&state, "get_widget_build", json!({"id": "dl:quad-lab"})).await;
    assert_eq!(missing_build.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn path_scope_survives_partial_edits_and_stays_out_of_progress() {
    let (_container, state) = seeded_state().await;
    let outcomes = json!([{"id":"compare","text":"Compare two methods."}]);
    let exclusions = json!([{"id":"history","title":"History","reason":"Comparison needs no chronology.",
        "near":"dl:opt","pointers":["dl:source"]}]);
    mcp_result(&state,"batch_save", json!({"items":[
        {"id":"dl:path","exclusions":exclusions},
        {"id":"dl:source","kind":"resource","title":"Further reading","resource_type":"article","url":"https://example.org/source"}
    ]})).await;
    mcp_result(
        &state,
        "save_path",
        json!({"id":"dl:path","outcomes":outcomes}),
    )
    .await;
    let args = json!({"id":"dl:path"});
    let detail = mcp_result(&state, "get_path", args.clone()).await;
    let data = &detail["document"]["data"];
    assert_eq!(data["outcomes"], outcomes);
    assert_eq!(data["exclusions"], exclusions);
    assert_eq!(detail["pointer_titles"]["dl:source"], "Further reading");
    assert_eq!(data["primary"], json!(["dl:opt", "dl:moe"]));
    let (status, learner) = http_json(
        &state,
        "POST",
        "/api/operations/get_path",
        Some("bob"),
        Some(args.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(learner["document"], detail["document"]);
    let orient = mcp_result(&state, "orient", json!({})).await;
    assert_eq!(orient["paths"][0]["total_topics"], 2);
    assert_eq!(orient["open_notes"], json!([]));
    let source = state.app.store.get("dl:source", false).await.unwrap();
    assert_eq!(source["backlinks"][0]["relation"], "reference");
    mcp_result(&state, "save_path", json!({"id":"dl:path","exclusions":[]})).await;
    let updated = mcp_result(&state, "get_path", args).await;
    assert!(updated["document"]["data"].get("exclusions").is_none());
    assert_eq!(updated["document"]["data"]["outcomes"], outcomes);
    assert_eq!(
        state.app.store.get("dl:source", false).await.unwrap()["backlinks"],
        json!([])
    );
}

#[tokio::test]
async fn one_link_connects_both_paths_and_order_outranks_a_relation() {
    let (_container, state) = seeded_state().await;
    let path = |id: &str, links: Value| json!({"id":id,"kind":"path","title":id,"goal":"Learn.","primary":["dl:opt"],"links":links});
    mcp_result(
        &state,
        "batch_save",
        json!({"items":[
            path("dl:intro", json!([{"relation":"progression","target_id":"dl:path"}])),
            path("dl:expert", json!([
                {"relation":"prerequisite","target_id":"dl:path"},
                {"relation":"related","target_id":"dl:path"},
                {"relation":"prerequisite","target_id":"dl:opt"}
            ])),
            path("dl:theory", json!([{"relation":"related","target_id":"dl:path"}]))
        ]}),
    )
    .await;

    let connections = |detail: &Value| detail["connections"].clone();
    let middle = mcp_result(&state, "get_path", json!({"id":"dl:path"})).await;
    assert_eq!(
        connections(&middle),
        json!([
            {"id":"dl:expert","title":"dl:expert","position":"after"},
            {"id":"dl:intro","title":"dl:intro","position":"before"},
            {"id":"dl:theory","title":"dl:theory","position":"related"}
        ])
    );
    let last = mcp_result(&state, "get_path", json!({"id":"dl:expert"})).await;
    assert_eq!(last["connections"][0]["position"], "before");
    assert_eq!(last["connections"].as_array().unwrap().len(), 1);

    let (_, public) = http_json(
        &state,
        "POST",
        "/api/public/operations/orient",
        None,
        Some(json!({})),
    )
    .await;
    let listed = public["paths"].as_array().unwrap();
    let summary = listed.iter().find(|p| p["id"] == "dl:path").unwrap();
    assert_eq!(connections(summary), connections(&middle));

    mcp_result(&state, "save_path", json!({"id":"dl:theory","links":[]})).await;
    let theory = mcp_result(&state, "get_path", json!({"id":"dl:theory"})).await;
    assert_eq!(theory["connections"], json!([]));
}

#[tokio::test]
async fn a_path_keeps_its_department_through_edits_and_orient_lists_it() {
    let (_container, state) = seeded_state().await;
    mcp_result(
        &state,
        "save_path",
        json!({"id":"dl:path","department":" Machine learning "}),
    )
    .await;
    mcp_result(
        &state,
        "save_path",
        json!({"id":"dl:path","summary":"New."}),
    )
    .await;
    let detail = mcp_result(&state, "get_path", json!({"id":"dl:path"})).await;
    assert_eq!(detail["document"]["data"]["department"], "Machine learning");
    let (_, public) = http_json(
        &state,
        "POST",
        "/api/public/operations/orient",
        None,
        Some(json!({})),
    )
    .await;
    let listed = public["paths"].as_array().unwrap();
    let summary = listed.iter().find(|p| p["id"] == "dl:path").unwrap();
    assert_eq!(summary["department"], "Machine learning");

    let long = "x".repeat(61);
    let response = mcp_call_json(
        &state,
        "alice",
        "save_path",
        json!({"id":"dl:path","department":long}),
    )
    .await;
    assert_eq!(
        response["result"]["structuredContent"]["code"], "invalid_input",
        "{response}"
    );
    mcp_result(&state, "save_path", json!({"id":"dl:path","department":""})).await;
    let cleared = mcp_result(&state, "get_path", json!({"id":"dl:path"})).await;
    assert!(cleared["document"]["data"].get("department").is_none());
}

#[tokio::test]
async fn path_scope_rejects_invalid_entries_and_off_route_anchors() {
    let (_container, state) = seeded_state().await;
    for patch in [
        json!({"outcomes":[{"id":"a","text":" " }]}),
        json!({"outcomes":[{"id":"a","text":"A"},{"id":"a","text":"B"}]}),
        json!({"exclusions":[{"id":"x","title":"X","reason":" "}]}),
        json!({"exclusions":[{"id":"x","title":"X","reason":"Y","near":"other"}]}),
        json!({"exclusions":[{"id":"x","title":"X","reason":"Y","pointers":["dl:opt"]}]}),
    ] {
        let mut args = patch;
        args["id"] = json!("dl:path");
        let response = mcp_call_json(&state, "alice", "save_path", args).await;
        assert_eq!(
            response["result"]["structuredContent"]["code"], "invalid_input",
            "{response}"
        );
    }
    assert_eq!(
        state.app.store.get("dl:path", false).await.unwrap()["revision"],
        1
    );
}

#[tokio::test]
async fn every_content_kind_has_one_guidance_record_and_no_library_seed() {
    let (_container, app) = setup_app().await;
    let actor = Actor::authenticated("alice", Role::Author);
    let orient = app.execute(&actor, "orient", json!({})).await.unwrap();
    let scopes = orient["guidance_scopes"].as_array().unwrap();
    let names: Vec<_> = scopes
        .iter()
        .map(|g| g["scope"].as_str().unwrap())
        .collect();
    assert_eq!(names, pathiel::domain::GUIDANCE_SCOPES);
    assert_eq!(orient["north_star_revision"], 1);
    assert_eq!(orient["paths"], json!([]));
    for scope in names {
        let record = app
            .execute(&actor, "guide", json!({"topic":scope}))
            .await
            .unwrap();
        assert_eq!(record["revision"], 1);
        assert_eq!(record["exemplars"], json!([]));
        let body = record["body"].as_str().unwrap();
        if scope == "north_star" {
            assert_eq!(body, "");
        } else {
            assert_eq!(
                body.lines().filter(|s| !s.is_empty()).collect::<Vec<_>>(),
                ["## Purpose", "## Shape", "## Done when", "## Anti-patterns"]
            );
        }
    }
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM guidance_revisions")
        .fetch_one(&app.store.pool)
        .await
        .unwrap();
    assert_eq!(count, 0);
}

#[tokio::test]
async fn guidance_patches_preserve_history_and_only_current_exemplars_link_back() {
    let (_container, state) = seeded_state().await;
    let patch = json!({"scope":"concept","exemplars":["dl:adamw"],"expected_revision":1});
    let denied = mcp_call_json(&state, "bob", "save_guidance", patch.clone()).await;
    assert_eq!(denied["result"]["structuredContent"]["code"], "forbidden");
    let saved = mcp_result(&state, "save_guidance", patch.clone()).await;
    assert_eq!(saved["actor"], "alice");
    assert_eq!(saved["revision"], 2);
    let stale = mcp_call_json(&state, "alice", "save_guidance", patch).await;
    assert_eq!(
        stale["result"]["structuredContent"]["code"],
        "revision_conflict"
    );
    let body =
        "## Purpose\nExample\n## Shape\n```\n## Inside code\n```\n## Done when\n## Anti-patterns";
    let (status, updated) = http_json(
        &state,
        "POST",
        "/api/operations/save_guidance",
        Some("alice"),
        Some(json!({"scope":"concept","body":body})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(updated["exemplars"], json!(["dl:adamw"]));
    assert_eq!(updated["revision"], 3);
    let old = mcp_result(&state, "guide", json!({"topic":"concept","revision":2})).await;
    assert_eq!(old, saved);
    let read = mcp_result(&state, "read", json!({"id":"dl:adamw"})).await;
    assert_eq!(
        read["content"]["guidance_backlinks"],
        json!([{"scope":"concept","revision":3}])
    );
    assert_eq!(read["content"]["revision"], 1);
    let cleared = mcp_result(
        &state,
        "save_guidance",
        json!({"scope":"concept","exemplars":[]}),
    )
    .await;
    assert_eq!(cleared["body"], body);
    let read = mcp_result(&state, "read", json!({"id":"dl:adamw"})).await;
    assert_eq!(read["content"]["guidance_backlinks"], json!([]));
    for invalid in [
        json!({"scope":"unknown","body":"test"}),
        json!({"scope":"path","body":"## Shape"}),
        json!({"scope":"path","exemplars":["absent"]}),
    ] {
        let response = mcp_call_json(&state, "alice", "save_guidance", invalid).await;
        assert_eq!(
            response["result"]["structuredContent"]["code"],
            "invalid_input"
        );
    }
}

#[tokio::test]
async fn publication_stamps_guidance_by_kind_without_rewriting_content() {
    let (_container, state) = seeded_state().await;
    let before = state.app.store.get("dl:opt", false).await.unwrap();
    assert_eq!(
        before["provenance"]["guidance"],
        json!({"north_star":1,"topic":1})
    );
    mcp_result(
        &state,
        "save_guidance",
        json!({"scope":"north_star","body":"# Example"}),
    )
    .await;
    mcp_result(
        &state,
        "save_guidance",
        json!({"scope":"topic","exemplars":["dl:opt"]}),
    )
    .await;
    let orient = mcp_result(&state, "orient", json!({})).await;
    assert_eq!(orient["north_star_revision"], 2);
    assert_eq!(state.app.store.get("dl:opt", false).await.unwrap(), before);
    let older = mcp_result(&state, "list_outdated_items", json!({"scope":"topic"})).await;
    assert_eq!(older.as_array().unwrap().len(), 2);
    mcp_result(
        &state,
        "batch_save",
        json!({"items":[
            {"id":"dl:opt","summary":"Revised example"},
            {"id":"dl:path","authoring_emphasis":"Private example"}
        ]}),
    )
    .await;
    let after = state.app.store.get("dl:opt", false).await.unwrap();
    assert_eq!(
        after["provenance"]["guidance"],
        json!({"north_star":2,"topic":2})
    );
    let path = state.app.store.get("dl:path", false).await.unwrap();
    assert_eq!(
        path["provenance"]["guidance"],
        json!({"north_star":2,"path":1})
    );
    let older = mcp_result(&state, "list_outdated_items", json!({"scope":"topic"})).await;
    assert_eq!(older.as_array().unwrap().len(), 1);
    assert_eq!(older[0]["id"], "dl:moe");
    assert_eq!(older[0]["saved_revision"], 1);
    assert_eq!(older[0]["current_revision"], 2);
    let all = mcp_result(&state, "list_outdated_items", json!({"scope":"north_star"})).await;
    assert_eq!(all.as_array().unwrap().len(), 6);
    let path = mcp_result(&state, "get_path", json!({"id":"dl:path"})).await;
    assert_eq!(
        path["document"]["data"]["authoring_emphasis"],
        "Private example"
    );
    for op in ["read", "get_path"] {
        let learner = mcp_call_json(&state, "bob", op, json!({"id":"dl:path"})).await;
        assert_eq!(learner["result"]["isError"], false);
        assert!(!learner.to_string().contains("Private example"));
    }
    let denied = mcp_call_json(
        &state,
        "bob",
        "list_outdated_items",
        json!({"scope":"topic"}),
    )
    .await;
    assert_eq!(denied["result"]["structuredContent"]["code"], "forbidden");
}

#[tokio::test]
async fn only_current_exemplar_references_block_withdrawal() {
    let (_container, state) = seeded_state().await;
    unlink_quiz(&state).await;
    mcp_result(
        &state,
        "save_guidance",
        json!({"scope":"assessment","exemplars":["dl:opt-quiz"]}),
    )
    .await;
    let args = json!({"id":"dl:opt-quiz"});
    let blocked = author_op(&state, "delete_assessment", args.clone()).await;
    assert_eq!(blocked.0, StatusCode::CONFLICT);
    assert_eq!(
        blocked.1["references"][0]["source_id"],
        "guidance:assessment"
    );
    mcp_result(
        &state,
        "save_guidance",
        json!({"scope":"assessment","exemplars":[]}),
    )
    .await;
    assert_eq!(
        author_op(&state, "delete_assessment", args).await.0,
        StatusCode::OK
    );
}

#[tokio::test]
async fn instructional_routes_are_versioned_and_resolve_from_both_directions() {
    let (_container, state) = seeded_state().await;
    let sections = json!([
        {"id":"first","title":"First", "objective_ids":["obj-wd"],
         "materials":[
            {"item_id":"dl:guided","role":"instruction","required":true,"objective_ids":["obj-wd"]},
            {"item_id":"dl:adamw","role":"reference","required":false,"lesson_id":"dl:guided"}
         ], "assessments":["dl:opt-quiz"]},
        {"id":"second","title":"Second","prerequisites":["first"]}
    ]);
    mcp_result(
        &state,
        "batch_save",
        json!({"collection":"deep-learning","items":[
            {"kind":"lesson","id":"dl:guided","title":"Guided","assessments":["dl:opt-quiz"],
                "instructional_design":lesson_design(&[])},
            {"kind":"topic","id":"dl:opt","sections":sections},
            {"kind":"path","id":"dl:path","assessments":["dl:opt-quiz"]}
        ]}),
    )
    .await;
    mcp_result(
        &state,
        "save_topic",
        json!({"id":"dl:opt","summary":"Edited"}),
    )
    .await;
    let path = mcp_result(&state, "get_path", json!({"id":"dl:path"})).await;
    assert_eq!(path["document"]["data"]["assessments"][0], "dl:opt-quiz");
    let topics = path["topics"].as_array().unwrap();
    let opt = &topics.iter().find(|t| t["id"] == "dl:opt").unwrap()["data"];
    assert_eq!(opt["sections"][1]["prerequisites"][0], "first");
    assert_eq!(opt["materials"][0], "dl:adamw");
    assert!(
        topics.iter().find(|t| t["id"] == "dl:moe").unwrap()["data"]
            .get("sections")
            .is_none()
    );

    for event in ["completed", "opened"] {
        mcp_result(
            &state,
            "record_activity",
            json!({"id":"dl:guided","event":event}),
        )
        .await;
    }
    let query = json!({"item_ids":["dl:adamw"]});
    let route = mcp_result(&state, "get_instruction", query.clone()).await;
    assert_eq!(
        route["owners"][0]["sections"][0]["materials"][1]["lesson_id"],
        "dl:guided"
    );
    assert_eq!(route["items"]["dl:guided"]["title"], "Guided");
    assert_eq!(route["activity"][0]["event"], "completed");
    assert_eq!(route["understanding"], json!([]));
    let bob = mcp_call_json(&state, "bob", "get_instruction", query).await;
    assert_eq!(
        bob["result"]["structuredContent"]["result"]["activity"],
        json!([])
    );
    let scopes = author_op(
        &state,
        "get_instruction",
        json!({"item_ids":["dl:opt-quiz","dl:q-choice"]}),
    )
    .await
    .1;
    assert_eq!(scopes["owners"].as_array().unwrap().len(), 3);
    assert!(scopes["items"].get("dl:q-choice").is_none());
    let deleted = mcp_result(
        &state,
        "delete_question_bank",
        json!({"collection":"deep-learning"}),
    )
    .await;
    assert_eq!(deleted["paths_updated"], 1);
    assert_eq!(deleted["topics_updated"], 1);
    let route = mcp_result(&state, "get_instruction", json!({"item_ids":["dl:opt"]})).await;
    assert_eq!(route["owners"][0]["sections"][0]["assessments"], json!([]));
}

#[tokio::test]
async fn instructional_routes_reject_dangling_or_mistyped_associations() {
    let (_container, state) = seeded_state().await;
    for patch in [
        json!({"objective_ids":["obj-route"]}),
        json!({"prerequisites":["missing"]}),
        json!({"prerequisites":["s"]}),
        json!({"assessments":["dl:adamw"]}),
        json!({"materials":[{"item_id":"dl:q-choice","role":"instruction","required":true}]}),
        json!({"materials":[{"item_id":"dl:adamw","role":"instruction","required":true},
            {"item_id":"dl:opt","role":"reference","required":false,"lesson_id":"dl:adamw"}]}),
        json!({"materials":[{"item_id":"dl:adamw","role":"reference","required":false,"lesson_id":"missing"}]}),
    ] {
        let mut section = json!({"id":"s","title":"Section"});
        section
            .as_object_mut()
            .unwrap()
            .extend(patch.as_object().unwrap().clone());
        let reply = mcp_call_json(
            &state,
            "alice",
            "save_topic",
            json!({"id":"dl:opt","sections":[section]}),
        )
        .await;
        assert_eq!(reply["result"]["isError"], true, "{reply}");
    }
    let route = mcp_result(&state, "get_instruction", json!({"item_ids":["dl:opt"]})).await;
    assert_eq!(route["owners"][0]["sections"], json!([]));
}

#[tokio::test]
async fn concept_navigation_resolves_current_links_and_aggregates_practice() {
    let (_container, state) = seeded_state().await;
    mcp_result(&state,"batch_save",json!({"collection":"deep-learning","items":[
        {"kind":"concept","id":"dl:parent","title":"Whole"},
        {"kind":"concept","id":"dl:part","title":"Part","links":[{"target_id":"dl:parent","relation":"part_of"}]},
        {"kind":"lesson","id":"dl:unit","title":"Lesson","links":[
            {"target_id":"dl:part","relation":"teaches"},{"target_id":"dl:adamw","relation":"teaches"},
            {"target_id":"dl:parent","relation":"prerequisite"}],
            "instructional_design":lesson_design(&["dl:part","dl:adamw"])},
        {"kind":"worked_example","id":"dl:example","title":"Example","links":[{"target_id":"dl:part","relation":"demonstrates"}]},
        {"kind":"resource","id":"dl:book","title":"Book","url":"https://example.com","resource_type":"book","links":[
            {"target_id":"dl:part","relation":"covers","locator":"p. 5","explanation":"First passage"},
            {"target_id":"dl:part","relation":"covers","start_seconds":30,"end_seconds":70},
            {"target_id":"dl:parent","relation":"covers","locator":"p. 7"}]},
        {"kind":"topic","id":"dl:opt","objectives":[{"id":"obj-wd","text":"Goal","concept_ids":["dl:part","dl:adamw"]}]}
    ]})).await;
    mcp_result(
        &state,
        "save_resource",
        json!({"id":"dl:book","title":"Revised book"}),
    )
    .await;
    let args = json!({"item_ids":["dl:part"]});
    let result = mcp_result(&state, "get_instruction", args.clone()).await;
    assert_eq!(
        result["practice"],
        json!([{"concept_id":"dl:part","assessment_id":"dl:opt-quiz"}])
    );
    assert!(!result.to_string().contains("dl:q-"));
    assert_eq!(result["items"]["dl:book"]["title"], "Revised book");
    let links = result["concept_links"].as_array().unwrap();
    assert_eq!(links.len(), 5, "{links:?}");
    assert!(
        links
            .iter()
            .any(|l| l["start_seconds"] == 30 && l["end_seconds"] == 70)
    );
    assert!(
        links
            .iter()
            .any(|l| l["locator"] == "p. 5" && l["explanation"] == "First passage")
    );
    let part = mcp_result(&state, "read", json!({"id":"dl:part"})).await;
    let back = part["content"]["backlinks"].as_array().unwrap();
    assert!(back.iter().any(|l| l["locator"] == "p. 5"));
    assert!(back.iter().any(|l| l["relation"] == "aligns"));
    let topic = mcp_result(&state, "get_instruction", json!({"item_ids":["dl:opt"]})).await;
    assert!(
        topic["concept_links"]
            .as_array()
            .unwrap()
            .iter()
            .any(|l| l["source_id"] == "dl:unit")
    );
    let lesson = mcp_result(&state, "get_instruction", json!({"item_ids":["dl:unit"]})).await;
    assert_eq!(lesson["concept_links"].as_array().unwrap().len(), 3);
    mcp_result(
        &state,
        "save_knowledge",
        json!({"id":"dl:unit","links":[],"instructional_design":lesson_design(&[])}),
    )
    .await;
    let updated = mcp_result(&state, "get_instruction", args).await;
    assert!(updated["items"].get("dl:unit").is_none());
}

#[tokio::test]
async fn concept_links_check_kinds_locations_and_cycles() {
    let (_container, state) = seeded_state().await;
    mcp_result(&state,"save_knowledge",json!({"id":"dl:b","kind":"concept","title":"B","links":[{"relation":"part_of","target_id":"dl:adamw"}]})).await;
    for item in [
        json!({"id":"dl:adamw","links":[{"relation":"part_of","target_id":"dl:b"}]}),
        json!({"id":"dl:adamw","links":[{"relation":"teaches","target_id":"dl:b"}]}),
        json!({"id":"dl:new","kind":"lesson","title":"A","links":[{"relation":"teaches","target_id":"dl:opt"}],
            "instructional_design":lesson_design(&["dl:opt"])}),
        json!({"id":"dl:opt","objectives":[{"id":"obj-wd","text":"Goal","concept_ids":["dl:moe"]}]}),
        json!({"id":"dl:r","kind":"resource","title":"R","resource_type":"book","url":"https://example.org","links":[{"relation":"covers","target_id":"dl:b","locator":" "}]}),
        json!({"id":"dl:r","kind":"resource","title":"R","resource_type":"video","url":"https://example.org","links":[{"relation":"covers","target_id":"dl:b","start_seconds":5,"end_seconds":3}]}),
    ] {
        let result = mcp_call_json(&state, "alice", "batch_save", json!({"items":[item]})).await;
        assert_eq!(result["result"]["isError"], true, "{result}");
    }
}

#[tokio::test]
async fn question_concept_targets_follow_reveal_and_remain_pinned() {
    let (_container, state) = seeded_state().await;
    let targets = json!([{"item_id":"dl:adamw","objective_id":null,"dimension":"application"},{"item_id":"dl:opt","objective_id":"obj-wd","dimension":"application"}]);
    mcp_result(
        &state,
        "save_question",
        json!({"id":"dl:q-choice","targets":targets}),
    )
    .await;
    let route = mcp_result(&state, "get_instruction", json!({"item_ids":["dl:adamw"]})).await;
    assert_eq!(route["practice"][0]["assessment_id"], "dl:opt-quiz");
    let args = json!({"id":"dl:opt-quiz"});
    let learner = mcp_call_json(&state, "bob", "read", args.clone()).await;
    let assessment = &learner["result"]["structuredContent"]["result"]["content"];
    assert_eq!(assessment["document"]["data"]["type"], "assessment");
    assert!(!assessment.to_string().contains("dl:q-"));
    let active = mcp_result(&state, "start_assessment", args.clone()).await;
    let preview = author_op(&state, "preview_assessment", args).await.1;
    let read = mcp_result(
        &state,
        "read",
        json!({"id":"dl:q-choice","include_personal":true}),
    )
    .await;
    for result in [&active, &preview, &read] {
        assert!(!result.to_string().contains("targets"));
        assert!(!result.to_string().contains("dl:adamw"));
    }
    mcp_result(
        &state,
        "save_question",
        json!({"id":"dl:q-choice","targets":[{"item_id":"dl:opt","dimension":"recall"}]}),
    )
    .await;
    let attempt = &active["attempt"]["id"];
    for (id, answer) in [("dl:q-choice", "a"), ("dl:q-rubric", "Text")] {
        mcp_result(
            &state,
            "record_answer",
            json!({"attempt_id":attempt,"question_id":id,"answer":answer}),
        )
        .await;
    }
    let done = mcp_result(&state, "submit_assessment", json!({"attempt_id":attempt})).await;
    assert_eq!(done["questions"][0]["question"]["data"]["targets"], targets);
    let route = mcp_result(&state, "get_instruction", json!({"item_ids":["dl:adamw"]})).await;
    assert_eq!(route["understanding"][0]["state"], "demonstrated");
}

#[tokio::test]
async fn block_structure_is_checked_at_publication_over_http_and_mcp() {
    let (_container, state) = seeded_state().await;
    let guide = mcp_result(&state, "guide", json!({"topic":"links_and_markdown"})).await;
    for name in ["reveal", "figure", "definition"] {
        assert!(guide["blocks"]["use"][name].is_string(), "{name}");
    }

    // A block inside a block, holding math, a link and a code fence with block-like lines.
    let nested = ":::reveal Outer\nSee [experts](pathiel:dl:moe).\n\n:::reveal[open] Inner\n$$x^2$$\n```md\n:::not-a-block\n:::\n```\n:::\n:::";
    let saved = mcp_result(
        &state,
        "save_knowledge",
        json!({"id":"dl:moe-bias","body":nested}),
    )
    .await;
    assert_eq!(saved["saved"][0]["id"], "dl:moe-bias", "{saved}");
    let published = state.app.store.get_doc("dl:moe-bias").await.unwrap();
    assert_eq!(published.1.body, nested);

    let broken = "Intro.\n:::sidebar Extra\nText.\n:::\n:::reveal Hint\nNever closed.";
    let (status, http) = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:moe-bias","body":broken}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(http["code"], "markdown_blocks");
    assert_eq!(http["item_id"], "dl:moe-bias");
    let found: Vec<(u64, &str)> = http["problems"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| (p["line"].as_u64().unwrap(), p["code"].as_str().unwrap()))
        .collect();
    assert_eq!(
        found,
        [
            (2, "unknown_block"),
            (4, "stray_closer"),
            (5, "unclosed_block")
        ]
    );
    assert!(http["error"].as_str().unwrap().contains("line 2"));
    assert!(
        http["next_action"]
            .as_str()
            .unwrap()
            .contains("links_and_markdown")
    );

    let mcp = mcp_call_json(
        &state,
        "alice",
        "batch_save",
        json!({"items":[{"id":"dl:moe-bias","body":broken}]}),
    )
    .await;
    assert_eq!(mcp["result"]["isError"], true, "{mcp}");
    assert_eq!(
        mcp["result"]["structuredContent"]["code"],
        "markdown_blocks"
    );
    assert_eq!(
        mcp["result"]["structuredContent"]["problems"],
        http["problems"]
    );

    // A drawing the page would show with parts missing is reported the same way.
    let drawing = ":::figure A dot\n```svg\n<svg viewBox=\"0 0 10 10\">\n<style>circle{fill:red}</style>\n<circle cx=\"5\" cy=\"5\" r=\"4\"/>\n</svg>\n```\n:::";
    let (status, dropped) = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:moe-bias","body":drawing}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(dropped["problems"][0]["line"], 4);
    assert_eq!(dropped["problems"][0]["code"], "drawing_element");

    // None of the failed saves replaced the published revision.
    let after = state.app.store.get_doc("dl:moe-bias").await.unwrap();
    assert_eq!((after.0, after.1.body), (published.0, published.1.body));

    // A captioned drawing and a definition publish.
    let whole = drawing.replace("<style>circle{fill:red}</style>\n", "");
    let rich = format!("{whole}\n\n:::definition Dot\nA filled circle.\n\n$$r=4$$\n:::");
    let saved = mcp_result(
        &state,
        "save_knowledge",
        json!({"id":"dl:moe-bias","body":rich}),
    )
    .await;
    assert_eq!(saved["saved"][0]["status"], "updated", "{saved}");
}

#[tokio::test]
async fn tabs_trees_and_annotated_equations_are_checked_at_publication() {
    let (_container, state) = seeded_state().await;
    let guide = mcp_result(&state, "guide", json!({"topic":"links_and_markdown"})).await;
    for name in ["tabs", "tab", "tree", "annotate"] {
        assert!(guide["blocks"]["use"][name].is_string(), "{name}");
    }

    // A tab with no label, a tree of parts with no concept and a term nobody explains.
    let broken = ":::tabs Views\n:::tab\nOne.\n:::\n:::\n:::tree[parts] Parts\n- Only words\n:::\n:::annotate\n$$\\term{1}{a}+\\term{2}{b}$$\n\n1. a\n:::";
    let (status, failed) = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:moe-bias","body":broken}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(failed["code"], "markdown_blocks");
    let found: Vec<(u64, &str)> = failed["problems"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| (p["line"].as_u64().unwrap(), p["code"].as_str().unwrap()))
        .collect();
    assert_eq!(
        found,
        [
            (2, "missing_title"),
            (6, "tree_without_concept"),
            (10, "annotation_term")
        ]
    );
    assert!(
        failed["problems"][2]["message"]
            .as_str()
            .unwrap()
            .contains("Term 2 has no explanation")
    );

    let whole = ":::tabs Views\n:::tab Equation\n$$y=2x$$\n:::\n:::tab In words\nTwice.\n:::\n:::\n\n:::tree How it fits\n- Root\n  - [Experts](pathiel:dl:moe)\n:::\n\n:::tree[parts] Parts\n[Experts](pathiel:dl:moe)\n:::\n\n:::annotate Sum\n$$\\term{1}{a}+\\term{2}{b}$$\n\n1. $a$ is the first.\n2. $b$ is the second.\n:::";
    let saved = mcp_result(
        &state,
        "save_knowledge",
        json!({"id":"dl:moe-bias","body":whole}),
    )
    .await;
    assert_eq!(saved["saved"][0]["status"], "updated", "{saved}");
    let published = state.app.store.get_doc("dl:moe-bias").await.unwrap();
    assert_eq!(published.1.body, whole);
}

#[tokio::test]
async fn authors_get_an_upload_address_over_http_and_mcp_and_learners_do_not() {
    use pathiel::uploads::{Credentials, Media};
    let (_container, mut state) = seeded_state().await;
    let request = json!({"filename":"Loss curve.png","content_type":"image/png","bytes":48211});

    // A server with no media bucket says so instead of handing out an address.
    let (status, none) = author_op(&state, "create_upload", request.clone()).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(none["code"], "uploads_unavailable");

    state.app.media = Some(Media::new(
        "pathiel-media-test",
        "us-east-1",
        "https://media.example.test",
        Credentials {
            access_key: "AKIAIOSFODNN7EXAMPLE".into(),
            secret_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into(),
            session_token: None,
        },
    ));

    let (status, made) = author_op(&state, "create_upload", request.clone()).await;
    assert_eq!(status, StatusCode::OK, "{made}");
    let url = made["url"].as_str().unwrap();
    assert!(url.starts_with("https://media.example.test/") && url.ends_with("/loss-curve.png"));
    assert_eq!(made["markdown"], format!("![Describe the image]({url})"));
    let key = url.trim_start_matches("https://media.example.test");
    let upload = made["upload"]["url"].as_str().unwrap();
    assert!(
        upload.starts_with(&format!(
            "https://pathiel-media-test.s3.us-east-1.amazonaws.com{key}?"
        )),
        "{upload}"
    );
    assert!(upload.contains("X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost"));
    assert_eq!(made["upload"]["method"], "PUT");
    assert_eq!(
        made["upload"]["headers"],
        json!({"Content-Type":"image/png"})
    );

    // The same operation as an MCP tool, and each request gets its own address.
    let again = mcp_result(&state, "create_upload", request.clone()).await;
    assert!(again["url"].as_str().unwrap().ends_with("/loss-curve.png"));
    assert_ne!(again["url"], made["url"]);
    let guide = mcp_result(&state, "guide", json!({"topic":"links_and_markdown"})).await;
    assert!(
        guide["uploads"]["content_types"]
            .as_array()
            .unwrap()
            .contains(&json!("image/png"))
    );

    // A file Pathiel will not serve is refused with what it does take.
    let (status, refused) = author_op(
        &state,
        "create_upload",
        json!({"filename":"page.html","content_type":"text/html","bytes":10}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(refused["code"], "invalid_upload");
    assert!(refused["error"].as_str().unwrap().contains("image/png"));
    assert!(refused["next_action"].as_str().unwrap().contains("uploads"));

    // Learners and visitors cannot upload, and the tool is not offered to a learner.
    let (status, _) = http_json(
        &state,
        "POST",
        "/api/operations/create_upload",
        Some("bob"),
        Some(request.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = http_json(
        &state,
        "POST",
        "/api/public/operations/create_upload",
        None,
        Some(request.clone()),
    )
    .await;
    assert!(status.is_client_error(), "{status}");
    let learner = mcp_call_json(&state, "bob", "create_upload", request).await;
    assert_eq!(learner["result"]["isError"], true, "{learner}");
}

#[tokio::test]
async fn a_lesson_carries_an_instructional_design_that_only_authors_read() {
    let (_container, state) = seeded_state().await;
    mcp_result(
        &state,
        "batch_save",
        json!({"collection":"deep-learning","items":[
            {"kind":"concept","id":"dl:idea-a","title":"Idea A"},
            {"kind":"concept","id":"dl:idea-b","title":"Idea B"}
        ]}),
    )
    .await;
    let teaches = |ids: &[&str]| -> Value {
        ids.iter()
            .map(|id| json!({"relation":"teaches","target_id":id}))
            .collect()
    };
    let lesson = |design: Value| {
        json!({
            "id":"dl:designed","kind":"lesson","title":"Designed lesson","body":"The lesson text.",
            "links": teaches(&["dl:idea-a","dl:idea-b"]),
            "instructional_design": design
        })
    };
    let problem_codes = |refused: &Value| -> Vec<(String, String)> {
        refused["problems"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| {
                let subject = p["concept_id"].as_str().unwrap_or("-");
                (p["code"].as_str().unwrap().to_owned(), subject.to_owned())
            })
            .collect()
    };
    let pair = |code: &str, subject: &str| (code.to_owned(), subject.to_owned());

    // A new lesson cannot be published without its design, over HTTP or MCP.
    let mut bare = lesson(Value::Null);
    bare.as_object_mut().unwrap().remove("instructional_design");
    let (status, refused) = author_op(&state, "save_knowledge", bare.clone()).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(refused["code"], "instructional_design");
    assert_eq!(problem_codes(&refused), vec![pair("missing_design", "-")]);
    assert!(
        refused["next_action"]
            .as_str()
            .unwrap()
            .contains("guide(topic='instructional_design')")
    );
    let by_mcp = mcp_call_json(&state, "alice", "batch_save", json!({"items":[bare]})).await;
    assert_eq!(by_mcp["result"]["isError"], true, "{by_mcp}");

    // A design out of step with what the lesson teaches is refused with every problem named.
    let mut uneven = lesson_design(&["dl:idea-a", "dl:adamw"]);
    uneven["concepts"][0]["motivation"] = json!("");
    let (status, refused) = author_op(&state, "save_knowledge", lesson(uneven)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{refused}");
    assert_eq!(
        problem_codes(&refused),
        vec![
            pair("missing_answer", "dl:idea-a"),
            pair("untaught_concept", "dl:adamw"),
            pair("unplanned_concept", "dl:idea-b"),
        ]
    );
    assert_eq!(refused["problems"][0]["field"], "motivation");
    let (status, _) = author_op(&state, "read", json!({"id":"dl:designed"})).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // A complete design is published with the lesson.
    let mut design = lesson_design(&["dl:idea-a", "dl:idea-b"]);
    design["premise"] = json!("Marmalade is the premise only authors may read.");
    let (status, saved) = author_op(&state, "save_knowledge", lesson(design.clone())).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["saved"][0]["revision"], 1);

    // Authors read it back over HTTP and MCP, and it travels in the author's export.
    let (_, read) = author_op(&state, "read", json!({"id":"dl:designed"})).await;
    assert_eq!(
        read["content"]["document"]["data"]["instructional_design"],
        design
    );
    let by_mcp = mcp_result(
        &state,
        "read",
        json!({"id":"dl:designed","include_personal":true}),
    )
    .await;
    assert_eq!(
        by_mcp["content"]["document"]["data"]["instructional_design"]["concepts"][1]["concept_id"],
        "dl:idea-b"
    );
    let (_, export) = http_json(
        &state,
        "GET",
        "/api/packages/deep-learning",
        Some("alice"),
        None,
    )
    .await;
    assert!(export.to_string().contains("Marmalade"));

    // Learners and visitors never receive it, by any read.
    for (user, route) in [
        (Some("bob"), "/api/operations"),
        (None, "/api/public/operations"),
    ] {
        for (operation, args) in [
            ("read", json!({"id":"dl:designed"})),
            ("read", json!({"id":"dl:designed","include_personal":true})),
            (
                "get_instruction",
                json!({"item_ids":["dl:designed","dl:idea-a"]}),
            ),
            ("search", json!({"query":"Designed lesson"})),
            ("search", json!({"query":"Marmalade"})),
        ] {
            let (status, seen) = http_json(
                &state,
                "POST",
                &format!("{route}/{operation}"),
                user,
                Some(args),
            )
            .await;
            assert_eq!(status, StatusCode::OK, "{operation} {seen}");
            let text = seen.to_string();
            assert!(
                !text.contains("Marmalade") && !text.contains("instructional_design"),
                "{user:?} {operation}: {text}"
            );
        }
    }
    let learner = mcp_call_json(&state, "bob", "read", json!({"id":"dl:designed"})).await;
    assert!(
        !learner.to_string().contains("instructional_design"),
        "{learner}"
    );
    // Search does not look inside a design, for anyone.
    let (_, found) = author_op(&state, "search", json!({"query":"Marmalade"})).await;
    assert!(!found.to_string().contains("dl:designed"), "{found}");

    // An edit that leaves the design alone keeps it.
    let (status, saved) = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:designed","body":"The lesson text, revised."}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["saved"][0]["revision"], 2);
    let (_, read) = author_op(&state, "read", json!({"id":"dl:designed"})).await;
    assert_eq!(
        read["content"]["document"]["data"]["instructional_design"],
        design
    );

    // Changing what the lesson teaches without its design, or removing the design, is refused.
    let (status, refused) = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:designed","links": teaches(&["dl:idea-a"])}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(
        problem_codes(&refused),
        vec![pair("untaught_concept", "dl:idea-b")]
    );
    let (status, refused) = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:designed","instructional_design":null}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(problem_codes(&refused), vec![pair("removed_design", "-")]);
    // The design and the links change together in one save, as a new revision.
    let (status, saved) = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:designed","links": teaches(&["dl:idea-a"]),
            "instructional_design": lesson_design(&["dl:idea-a"])}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["saved"][0]["revision"], 3);

    // A lesson from before designs existed still arrives by import and still takes edits.
    let older: pathiel::domain::Package = serde_json::from_value(json!({
        "schema_version":1,"id":"deep-learning","title":"Deep learning","version":"1",
        "entries":[{"expected_revision":null,"document":{
            "id":"dl:older","title":"Older lesson","body":"Text.",
            "links": teaches(&["dl:idea-a"]),"data":{"type":"lesson"}}}]
    }))
    .unwrap();
    state.app.store.import(older).await.unwrap();
    let (status, saved) = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:older","body":"Text, corrected."}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    let (_, read) = author_op(&state, "read", json!({"id":"dl:older"})).await;
    assert!(
        read["content"]["document"]["data"]
            .get("instructional_design")
            .is_none()
    );
    // Once it gains a design, it keeps one.
    let (status, _) = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:older","instructional_design": lesson_design(&["dl:idea-a"])}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = author_op(
        &state,
        "save_knowledge",
        json!({"id":"dl:older","instructional_design":null}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // The questions are in the guide and in the tool an author saves with.
    let guide = mcp_result(&state, "guide", json!({"topic":"instructional_design"})).await;
    assert_eq!(guide["concepts"]["questions"].as_array().unwrap().len(), 7);
    let (_, tools) = http_json(
        &state,
        "POST",
        "/mcp",
        Some("alice"),
        Some(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" })),
    )
    .await;
    let save = tools["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .find(|tool| tool["name"] == "save_knowledge")
        .unwrap();
    let intention = &save["inputSchema"]["properties"]["instructional_design"]["properties"]["concepts"]
        ["items"];
    assert_eq!(intention["required"].as_array().unwrap().len(), 8);
}

#[tokio::test]
async fn arconis_diagrams_and_uploads_enforce_publication_and_guide_parity() {
    let (_container, app) = setup_app().await;
    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };

    let guide = mcp_result(&state, "guide", json!({"topic":"links_and_markdown"})).await;
    assert!(
        guide["arconis"]["syntax"]
            .as_str()
            .unwrap()
            .contains("```arconis")
    );
    assert!(
        guide["uploads"]["content_types"]
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v == "application/vnd.arconis")
    );

    let hash = "b".repeat(64);
    let inline_pic_body = format!(
        "```arconis\narconis 1\npicture p \"FFT\" hash {hash} format image/png\ndata {hash} image/png \"iVBORw==\"\n```"
    );
    let (bad_status, bad_resp) = author_op(
        &state,
        "save_knowledge",
        json!({
            "id": "dsp:biquad-concept",
            "kind": "concept",
            "title": "Biquad Topology",
            "summary": "Direct Form I and II signal flow.",
            "body": inline_pic_body,
        }),
    )
    .await;
    assert_eq!(bad_status, StatusCode::BAD_REQUEST, "{bad_resp}");
    assert_eq!(bad_resp["code"], "markdown_blocks");
    assert_eq!(bad_resp["problems"][0]["code"], "arconis_inline_picture");

    let valid_body = ":::figure Direct Form delay\n```arconis\nnode x \"$x[n]$\"\nnode z \"$z^{-1}$\" right of x\nx -> z\n```\n:::\n\n```arconis\n{\"url\":\"https://media.pathiel.ahara.io/0123/full-biquad.arconis\",\"height\":420,\"caption\":\"Full biquad\"}\n```";
    let (ok_status, ok_resp) = author_op(
        &state,
        "save_knowledge",
        json!({
            "id": "dsp:biquad-concept",
            "kind": "concept",
            "title": "Biquad Topology",
            "summary": "Direct Form I and II signal flow.",
            "body": valid_body,
        }),
    )
    .await;
    assert_eq!(ok_status, StatusCode::OK, "{ok_resp}");
}

#[tokio::test]
async fn voltaflora_embeds_enforce_publication_checks_and_guide_parity() {
    let (_container, app) = setup_app().await;
    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };

    let guide = mcp_result(&state, "guide", json!({"topic":"links_and_markdown"})).await;
    assert!(
        guide["voltaflora"]["syntax"]
            .as_str()
            .unwrap()
            .contains("```voltaflora")
    );
    assert!(
        guide["voltaflora"]["seedbank_authoring"]
            .as_str()
            .unwrap()
            .contains("api.voltaflora.ahara.io/mcp")
    );

    let (bad_status, bad_resp) = author_op(
        &state,
        "save_knowledge",
        json!({
            "id": "dsp:resonant-lowpass",
            "kind": "concept",
            "title": "Resonant Low-Pass Filtering",
            "summary": "Explore cutoff and Q in a subtractive voice.",
            "body": "```voltaflora\n{\"seedbank\":\"BAD SLUG!\",\"editable\":{\"params\":{\"filter.Cutoff\":[0.9,0.1]}}}\n```",
        }),
    )
    .await;
    assert_eq!(bad_status, StatusCode::BAD_REQUEST, "{bad_resp}");
    assert_eq!(bad_resp["code"], "markdown_blocks");
    assert_eq!(bad_resp["problems"][0]["code"], "voltaflora_seedbank");
    assert_eq!(bad_resp["problems"][1]["code"], "voltaflora_editable");

    let sha = "c".repeat(64);
    let valid_body = format!(
        ":::figure Subtractive cutoff sweep\n```voltaflora\n{{\"seedbank\":\"subtractive-lowpass-intro\",\"sha256\":\"{sha}\",\"modules\":[\"osc\",\"filter\",\"vca\"],\"editable\":{{\"params\":{{\"filter.Cutoff\":[0.15,0.9],\"filter.Res\":true}},\"analog\":[\"filter\"]}},\"inspect\":[\"scope\",\"spectrum\"],\"style\":\"Bass\",\"height\":520}}\n```\n:::"
    );
    let (ok_status, ok_resp) = author_op(
        &state,
        "save_knowledge",
        json!({
            "id": "dsp:resonant-lowpass",
            "kind": "concept",
            "title": "Resonant Low-Pass Filtering",
            "summary": "Explore cutoff and Q in a subtractive voice.",
            "body": valid_body,
        }),
    )
    .await;
    assert_eq!(ok_status, StatusCode::OK, "{ok_resp}");
}

#[tokio::test]
async fn volvelle_embeds_and_uploads_enforce_publication_and_guide_parity() {
    let (_container, app) = setup_app().await;
    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };

    let guide = mcp_result(&state, "guide", json!({"topic":"links_and_markdown"})).await;
    assert!(
        guide["volvelle"]["syntax"]
            .as_str()
            .unwrap()
            .contains("```volvelle")
    );
    assert!(
        guide["uploads"]["content_types"]
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v == "application/vnd.volvelle+json")
    );

    let (bad_status, bad_resp) = author_op(
        &state,
        "save_knowledge",
        json!({
            "id": "orbital:lead-the-moon",
            "kind": "concept",
            "title": "Lunar Phase Lead",
            "summary": "Aim ahead of the Moon's 3-day travel.",
            "body": "```volvelle\n{\"formatVersion\":\"1.0\",\"id\":\"lead\",\"title\":\"Lead\",\"state\":{},\"assets\":{\"bg\":{\"kind\":\"image\",\"url\":\"data:image/png;base64,iVBORw==\"}},\"layouts\":{\"desktop\":{\"columns\":\"1fr\",\"frameOrder\":[\"f\"]},\"compact\":{\"columns\":\"1fr\",\"frameOrder\":[\"f\"]}},\"frames\":{\"f\":{\"kind\":\"polar\"}},\"marks\":{},\"presentation\":{\"base\":{\"frames\":[\"f\"],\"show\":[]},\"order\":[\"s\"],\"scenes\":{\"s\":{\"title\":\"S\"}}}}\n```",
        }),
    )
    .await;
    assert_eq!(bad_status, StatusCode::BAD_REQUEST, "{bad_resp}");
    assert_eq!(bad_resp["code"], "markdown_blocks");
    assert_eq!(bad_resp["problems"][0]["code"], "volvelle_inline_asset");

    let valid_body = ":::figure Lunar transfer phase lead\n```volvelle\n{\"url\":\"https://media.pathiel.ahara.io/0123/lead-the-moon.volvelle\",\"scene\":\"aim-transfer\",\"height\":480,\"caption\":\"Phase lead\",\"controls\":true,\"initialState\":{\"aimLeadDeg\":39.5}}\n```\n:::\n\nInspect [swept arc](vv:highlight:moonSweptArc) or jump to [Step 3](vv:scene:aim-transfer).";
    let (ok_status, ok_resp) = author_op(
        &state,
        "save_knowledge",
        json!({
            "id": "orbital:lead-the-moon",
            "kind": "concept",
            "title": "Lunar Phase Lead",
            "summary": "Aim ahead of the Moon's 3-day travel.",
            "body": valid_body,
        }),
    )
    .await;
    assert_eq!(ok_status, StatusCode::OK, "{ok_resp}");
}
