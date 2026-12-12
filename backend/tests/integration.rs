use base64::Engine;
use lambda_http::{Body, http::Request, http::StatusCode};
use pathiel::{
    application::Application,
    content::Store,
    db,
    domain::{Package, RevisionProvenance},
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

fn fixture_package() -> Package {
    serde_json::from_value(json!({
        "schema_version": 1,
        "id": "dl-test",
        "title": "Deep Learning Test Curriculum",
        "version": "1.0.0",
        "entries": [
            {
                "expected_revision": null,
                "document": {
                    "id": "dl:path",
                    "title": "Advanced Deep Learning",
                    "summary": "Core study route.",
                    "body": "Study optimization and routing.",
                    "tags": ["curriculum"],
                    "links": [],
                    "data": {
                        "type": "path",
                        "goal": "Master deep learning mechanisms.",
                        "primary": ["dl:opt", "dl:moe"],
                        "branches": []
                    }
                }
            },
            {
                "expected_revision": null,
                "document": {
                    "id": "dl:opt",
                    "title": "Optimization Dynamics",
                    "summary": "Curvature and adaptive optimizers.",
                    "body": "Links to [AdamW](pathiel:dl:adamw).",
                    "tags": ["optimization"],
                    "links": [],
                    "data": {
                        "type": "topic",
                        "objectives": [
                            { "id": "obj-wd", "text": "Distinguish decoupled weight decay from L2." }
                        ],
                        "materials": ["dl:adamw"],
                        "resources": [],
                        "assessments": ["dl:opt-quiz"],
                        "depth": "graduate"
                    }
                }
            },
            {
                "expected_revision": null,
                "document": {
                    "id": "dl:moe",
                    "title": "Mixture of Experts",
                    "summary": "Sparse routing and load balancing.",
                    "body": "Sparse routing dynamics.",
                    "tags": ["architecture", "moe"],
                    "links": [{ "target_id": "dl:opt", "relation": "prerequisite" }],
                    "data": {
                        "type": "topic",
                        "objectives": [
                            { "id": "obj-route", "text": "Diagnose router collapse." }
                        ],
                        "materials": [],
                        "resources": [],
                        "assessments": [],
                        "depth": "graduate"
                    }
                }
            },
            {
                "expected_revision": null,
                "document": {
                    "id": "dl:adamw",
                    "title": "Decoupled Weight Decay",
                    "summary": "Why L2 differs from weight decay under Adam.",
                    "body": "Adaptive scaling rescales the L2 gradient.",
                    "tags": ["optimization", "adamw"],
                    "links": [],
                    "data": { "type": "concept" }
                }
            },
            {
                "expected_revision": null,
                "document": {
                    "id": "dl:q-choice",
                    "title": "AdamW vs L2",
                    "summary": "Identify why L2 differs under Adam.",
                    "body": "Why does L2 regularization differ from decoupled weight decay in Adam?",
                    "tags": ["optimization"],
                    "links": [],
                    "data": {
                        "type": "question",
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
                    }
                }
            },
            {
                "expected_revision": null,
                "document": {
                    "id": "dl:q-rubric",
                    "title": "Derive decoupled decay",
                    "summary": "Derive the update difference.",
                    "body": "Derive the Adam update with L2 vs decoupled weight decay.",
                    "tags": ["optimization"],
                    "links": [],
                    "data": {
                        "type": "question",
                        "question_kind": "mathematical",
                        "choices": [],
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
                    }
                }
            },
            {
                "expected_revision": null,
                "document": {
                    "id": "dl:opt-quiz",
                    "title": "Optimization Check",
                    "summary": "Verify AdamW understanding.",
                    "body": "Two-question check.",
                    "tags": ["optimization"],
                    "links": [],
                    "data": {
                        "type": "assessment",
                        "mode": "quiz",
                        "questions": ["dl:q-choice", "dl:q-rubric"]
                    }
                }
            }
        ]
    }))
    .expect("fixture package")
}

async fn submit_and_evaluate_quiz(app: &Application) -> String {
    let started = app
        .execute("alice", "start_assessment", json!({ "id": "dl:opt-quiz" }))
        .await
        .expect("start_assessment");
    let attempt_id = started["attempt"]["id"]
        .as_str()
        .expect("attempt id")
        .to_owned();
    let bad = app
        .execute(
            "alice",
            "record_answer",
            json!({ "attempt_id": attempt_id, "question_id": "dl:q-choice", "answer": "z" }),
        )
        .await;
    app.execute(
        "alice",
        "record_answer",
        json!({ "attempt_id": attempt_id, "question_id": "dl:q-choice", "answer": "b" }),
    )
    .await
    .expect("record choice");
    app.execute(
        "alice",
        "record_answer",
        json!({
            "attempt_id": attempt_id,
            "question_id": "dl:q-rubric",
            "answer": "Update with decoupled decay."
        }),
    )
    .await
    .expect("record rubric");
    let submitted = app
        .execute(
            "alice",
            "submit_assessment",
            json!({ "attempt_id": attempt_id }),
        )
        .await
        .expect("submit");
    assert_eq!(
        (
            started["questions"][0].get("answer_key").is_none(),
            bad.is_err(),
            submitted["questions"][0].get("answer_key").is_some()
        ),
        (true, true, true)
    );
    attempt_id
}

async fn run_rubric_eval_checks(app: &Application, attempt_id: &str) {
    let recs = app
        .execute("alice", "get_recommendations", json!({}))
        .await
        .expect("recs");
    let bad_eval = app
        .execute(
            "alice",
            "evaluate_answer",
            json!({
                "attempt_id": attempt_id,
                "question_id": "dl:q-rubric",
                "evaluation": {
                    "score": 0.9,
                    "feedback": "Strong derivation.",
                    "criterion_results": [{ "criterion_id": "nonexistent", "score": 1.0 }],
                    "source": { "kind": "tutor_evaluation", "provider": "Claude" }
                }
            }),
        )
        .await;
    assert_eq!(
        (
            recs["pending_evaluations"].as_array().unwrap().len(),
            recs["gaps"].as_array().unwrap().len(),
            bad_eval.is_err()
        ),
        (1, 1, true)
    );
    app.execute(
        "alice",
        "evaluate_answer",
        json!({
            "attempt_id": attempt_id,
            "question_id": "dl:q-rubric",
            "evaluation": {
                "score": 0.9,
                "feedback": "Strong derivation.",
                "criterion_results": [
                    { "criterion_id": "update-eq", "score": 1.0 },
                    { "criterion_id": "scaling", "score": 0.8 }
                ],
                "source": { "kind": "tutor_evaluation", "provider": "Claude" }
            }
        }),
    )
    .await
    .expect("valid rubric evaluation");
}

async fn run_review_and_correction_checks(app: &Application) {
    let review = app
        .execute(
            "alice",
            "start_review_attempt",
            json!({ "title": "AdamW gap review", "limit": 5 }),
        )
        .await
        .expect("start_review_attempt");
    let profile = app
        .execute("alice", "get_learner_profile", json!({}))
        .await
        .expect("profile");
    let first_ev_id = profile["evidence"][0]["id"].as_str().expect("ev id");
    let corrected = app
        .execute(
            "alice",
            "correct_evidence",
            json!({
                "supersedes_id": first_ev_id,
                "outcome": "correction",
                "detail": "Misread question prompt; re-reviewed derivation.",
                "source": { "kind": "self_report", "provider": "web" }
            }),
        )
        .await
        .expect("correct_evidence");
    assert_eq!(
        (
            review["attempt"]["mode"].as_str(),
            review["attempt"]["title"].as_str(),
            review["questions"].as_array().unwrap().is_empty(),
            corrected["supersedes_id"].as_str()
        ),
        (
            Some("review"),
            Some("AdamW gap review"),
            false,
            Some(first_ev_id)
        )
    );
}

fn sample_bundle_args() -> Value {
    json!({
        "package_id": "dl-test",
        "title": "Auxiliary-loss-free MoE balancing",
        "rationale": "Cover modern router load balancing without degrading loss.",
        "citations": ["Wang et al. (2024) Auxiliary-Loss-Free Load Balancing Strategy for MoE"],
        "idempotency_key": "bundle-moe-001",
        "entries": [
            {
                "expected_revision": null,
                "document": {
                    "id": "dl:moe-bias-balance",
                    "title": "Auxiliary-Loss-Free Routing Bias",
                    "summary": "Dynamic per-expert bias balancing.",
                    "body": "Adjusts routing scores without adding interference gradients to [Mixture of Experts](pathiel:dl:moe).",
                    "tags": ["moe", "routing"],
                    "links": [{ "target_id": "dl:moe", "relation": "related" }],
                    "data": { "type": "concept" }
                }
            },
            {
                "expected_revision": null,
                "document": {
                    "id": "dl:moe-remediation",
                    "title": "MoE Routing Remediation",
                    "summary": "Focused topic on avoiding router collapse.",
                    "body": "Covers bias balancing.",
                    "tags": ["moe"],
                    "links": [{ "target_id": "dl:moe", "relation": "prerequisite" }],
                    "data": {
                        "type": "topic",
                        "objectives": [{ "id": "obj-bias", "text": "Explain bias-based routing balance." }],
                        "materials": ["dl:moe-bias-balance"],
                        "resources": [],
                        "assessments": [],
                        "depth": "graduate"
                    }
                }
            }
        ],
        "branch_proposal": {
            "path_id": "dl:path",
            "branch": {
                "id": "moe-deep-dive",
                "title": "MoE Routing Deep Dive",
                "description": "Extra branch after MoE.",
                "from_topic": "dl:moe",
                "rejoin_topic": null,
                "topics": ["dl:moe-remediation"]
            }
        },
        "source": { "kind": "tutor_observation", "provider": "Claude" }
    })
}

async fn propose_and_check_private_draft(state: &LambdaState) -> String {
    let args = sample_bundle_args();
    let first = state
        .app
        .execute("alice", "propose_content_bundle", args.clone())
        .await
        .expect("propose bundle");
    let replay = state
        .app
        .execute("alice", "propose_content_bundle", args)
        .await
        .expect("replay bundle");
    let draft_id = first["artifacts"][0].as_str().expect("draft id").to_owned();
    let alice_ctx = state
        .app
        .execute("alice", "get_learning_context", json!({ "id": "dl:moe" }))
        .await
        .expect("alice ctx");
    let bob_ctx = state
        .app
        .execute("bob", "get_learning_context", json!({ "id": "dl:moe" }))
        .await
        .expect("bob ctx");
    assert_eq!(
        (
            first["session_id"].clone(),
            replay["replayed"].clone(),
            Uuid::parse_str(&draft_id).is_ok(),
            alice_ctx["drafts"].as_array().unwrap().len(),
            bob_ctx["drafts"].as_array().unwrap().len()
        ),
        (replay["session_id"].clone(), json!(true), true, 1, 0)
    );
    draft_id
}

async fn publish_and_verify_bundle(state: &LambdaState, draft_id: &str) {
    let pub_req = Request::builder()
        .method("POST")
        .uri(format!(
            "https://api.pathiel.ahara.io/api/drafts/{draft_id}/publish"
        ))
        .header("authorization", make_bearer_jwt("alice"))
        .body(Body::Text("{}".into()))
        .expect("pub req");
    let pub_res = handle_request(pub_req, state).await.expect("pub res");
    let Body::Text(pub_body) = pub_res.body() else {
        panic!("expected text body");
    };
    let pub_json: Value = serde_json::from_str(pub_body).expect("parse publish json");
    let branch_prop_id = pub_json["branch_proposal_id"]
        .as_str()
        .expect("staged branch proposal");
    let published_item = state
        .app
        .execute(
            "alice",
            "get_content",
            json!({ "id": "dl:moe-bias-balance" }),
        )
        .await
        .expect("published concept");
    assert_eq!(
        (
            pub_res.status(),
            pub_json["published"].clone(),
            pub_json["changed"].clone(),
            published_item["provenance"]["kind"].as_str(),
            published_item["provenance"]["actor"].as_str()
        ),
        (
            StatusCode::OK,
            json!(true),
            json!(2),
            Some("draft_promotion"),
            Some("alice")
        )
    );
    state
        .app
        .execute(
            "alice",
            "apply_path_change",
            json!({ "proposal_id": branch_prop_id }),
        )
        .await
        .expect("apply staged branch");
}

async fn run_bundle_and_lambda_checks(state: &LambdaState) {
    let draft_id = propose_and_check_private_draft(state).await;
    publish_and_verify_bundle(state, &draft_id).await;

    let alice_path = state
        .app
        .execute("alice", "get_learning_path", json!({ "id": "dl:path" }))
        .await
        .expect("alice path");
    let bob_path = state
        .app
        .execute("bob", "get_learning_path", json!({ "id": "dl:path" }))
        .await
        .expect("bob path");
    let sessions = state
        .app
        .execute("alice", "list_sessions", json!({ "limit": 10 }))
        .await
        .expect("list_sessions");
    assert_eq!(
        (
            alice_path["personal_branches"].as_array().unwrap().len(),
            alice_path["personal_branches"][0]["compatible"].as_bool(),
            bob_path["personal_branches"].as_array().unwrap().len(),
            sessions.as_array().unwrap().is_empty()
        ),
        (1, Some(true), 0, false)
    );
}

async fn mcp_call_json(state: &LambdaState, payload: Value) -> Value {
    let req = Request::builder()
        .method("POST")
        .uri("https://api.pathiel.ahara.io/mcp")
        .header("authorization", make_bearer_jwt("alice"))
        .body(Body::Text(payload.to_string()))
        .expect("mcp req");
    let res = handle_request(req, state).await.expect("mcp res");
    assert_eq!(res.status(), StatusCode::OK);
    let Body::Text(body) = res.body() else {
        panic!("expected text");
    };
    serde_json::from_str(body).expect("parse mcp json")
}

async fn run_mcp_boundary_checks(state: &LambdaState) {
    let head_req = Request::builder()
        .method("HEAD")
        .uri("https://api.pathiel.ahara.io/mcp")
        .body(Body::Empty)
        .expect("head req");
    let head_res = handle_request(head_req, state).await.expect("head res");
    let unauth = Request::builder()
        .method("POST")
        .uri("https://api.pathiel.ahara.io/mcp")
        .body(Body::Text(
            r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#.into(),
        ))
        .expect("unauth");
    let unauth_res = handle_request(unauth, state).await.expect("unauth res");
    let blocked = mcp_call_json(
        state,
        json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": { "name": "apply_path_change", "arguments": { "proposal_id": Uuid::new_v4() } }
        }),
    )
    .await;
    let inv = mcp_call_json(
        state,
        json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": { "name": "list_content_inventory", "arguments": { "package_id": "dl-test" } }
        }),
    )
    .await;
    assert_eq!(
        (
            head_res.status(),
            head_res.headers().contains_key("mcp-protocol-version"),
            unauth_res.status(),
            unauth_res.headers().contains_key("www-authenticate"),
            blocked.get("error").is_some(),
            inv["result"]["isError"].as_bool(),
            inv.to_string().contains("model_answer")
        ),
        (
            StatusCode::OK,
            true,
            StatusCode::UNAUTHORIZED,
            true,
            true,
            Some(false),
            false
        )
    );
}

#[tokio::test]
async fn complete_vertical_slice_provenance_bundles_and_mcp_boundaries() {
    let (_container, app) = setup_app().await;

    let empty_pkgs = app.store.packages().await.expect("empty packages");
    let pkg = fixture_package();
    let prov = RevisionProvenance::authoring("alice", "web_import");
    let first = app
        .store
        .import_with_provenance(pkg.clone(), &prov)
        .await
        .expect("first import");
    let second = app
        .store
        .import_with_provenance(pkg, &prov)
        .await
        .expect("idempotent import");
    let tagged = app
        .execute("alice", "search_knowledge", json!({ "tag": "adamw" }))
        .await
        .expect("tag search");
    assert_eq!(
        (
            empty_pkgs.as_array().unwrap().is_empty(),
            first["changed"].clone(),
            second["unchanged"].clone(),
            tagged.as_array().unwrap().len(),
            tagged[0]["id"].as_str()
        ),
        (true, json!(7), json!(7), 1, Some("dl:adamw"))
    );

    let attempt_id = submit_and_evaluate_quiz(&app).await;
    run_rubric_eval_checks(&app, &attempt_id).await;
    run_review_and_correction_checks(&app).await;

    let state = LambdaState {
        app,
        api_base_url: "https://api.pathiel.ahara.io".into(),
        allowed_origin: "https://pathiel.ahara.io".into(),
    };
    run_bundle_and_lambda_checks(&state).await;
    run_mcp_boundary_checks(&state).await;
}
