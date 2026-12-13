# Pathiel

*From pāṭha — lesson, reading.*

A personal learning environment combining branching curricula, a connected knowledge library, assessments, evidence-based learner profiles, and external AI tutoring. Pathiel owns educational context and learning state; ChatGPT, Claude, and other MCP clients are interchangeable collaborators.

See [the approved plan](docs/PLAN.md) and [content contract](docs/CONTENT.md). ([docs/HANDOFF.md](docs/HANDOFF.md) is historical initial-handoff context only.)

## Project layout

- `backend/` — Rust library (`src/lib.rs`), local CLI/dev server (`src/main.rs`), and AWS Lambda HTTP/MCP handler (`src/bin/pathiel_api.rs` via `lambda_http`).
- `frontend/` — React/TypeScript/Vite web workspace (`pnpm`, ESLint + `@ahara/standards`, Prettier, Vitest, Ahara Cognito managed login).
- `db/migrations/` — PostgreSQL 16 schema and rollback scripts. Fresh databases contain schema only; PostgreSQL is the sole authoritative content library.
- `infrastructure/terraform/` — Ahara platform deployment (`alb-api`, `edge`, `cognito-app`, `website`).
- `docs/` — Approved plan, content contract, and historical handoff notes.

## Local development

Prerequisites: Rust toolchain (edition 2024), Node 24 + `pnpm`, Docker (for local PostgreSQL 16 and integration tests).

```sh
make db-up
export DATABASE_URL=postgres://pathiel:pathiel@127.0.0.1:5432/pathiel
export PATHIEL_LOCAL_LEARNER=local-owner
export RUST_LOG=pathiel=info
make backend
```

In a separate terminal:

```sh
cd frontend
pnpm install
pnpm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` and `/health` to `http://127.0.0.1:8080`. The local `pathiel serve` command is loopback-only and single-owner; do not expose it externally.

Author content through the web authoring view, MCP draft bundles (reviewed and batch-published in the authoring view), or transfer packages via CLI:

```sh
cd backend
cargo run --bin pathiel -- import /path/to/package.json
cargo run --bin pathiel -- export <package-id> > /tmp/export.json
```

## Validation

```sh
make ci
make test-integration
```

## Platform integration

Pathiel deploys through the shared Ahara CI/CD workflow (`.github/workflows/ci.yml` + `platform.yml`) using shared ALB, RDS, VPC, Cognito, `edge`, and `ahara-auth` CIMD for remote MCP (`https://api.pathiel.ahara.io/mcp`), and Ahara API keys (app `pathiel`) on `/api/*` and `/mcp`, which the `edge` swaps for JWTs the ALB checks. The `website` module serves the frontend from S3 and its HTML from the platform OG server Lambda, which reads the title and summary of a library item (`/knowledge/:id`) or path (`/paths/:id`) from `published_content` for link previews; every other route, and learner data of any kind, gets the default preview (`frontend/public/pathiel-social.png`). Educational content is authored and published through the content service independently of application deployments.
