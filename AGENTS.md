# Pathiel agent guide

Read `docs/PLAN.md` (approved design) and `docs/CONTENT.md` (content contract) before changing the system. Follow `ahara/INTEGRATION.md` and `ahara-standards`.

## Architectural invariants

- Preserve content / system / learner separation; PostgreSQL is the sole authoritative educational library (no checked-in curriculum or default seed). Keep subject knowledge out of application code.
- Record per-revision provenance on content publication; preserve revision-pinned assessment attempts, answer-key redaction before submission/reveal, and evidence provenance.
- Keep one shared domain-native `Application` boundary (`backend/src/application.rs`) for HTTP API, Lambda, and MCP at full parity (direct single-item and transactional bulk writes with provenance and revision checks; no draft or approval queues).
- Follow Ahara's JIT documentation and domain-native tool standards: expose `orient` and `guide` for on-demand discovery and return structured recovery hints on domain errors.
- Do not invent a competing identity provider. Production routes authenticate via ALB `jwt-validation` + shared Cognito / `ahara-auth` CIMD; `backend/src/main.rs` (`pathiel serve`) is loopback-only for local development.
- Use `lambda_http` (not Axum-on-Lambda) for `pathiel-api`, `rustls` + `ring` + embedded RDS CA bundle (`backend/certs/rds-global-bundle.pem`) for RDS TLS, and `pnpm` for the frontend.
- Do not publish personal data or credentials.

## Verification

Run `make ci` (Clippy with cognitive-complexity threshold, `rustfmt`, ESLint with `@ahara/standards`, Prettier, `tsc --noEmit`, Rust unit tests, Vitest, `terraform fmt -check`). Run `cd backend && cargo test --test integration` to execute the PostgreSQL 16 `testcontainers-rs` suite.
