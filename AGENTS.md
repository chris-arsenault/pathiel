# Pathiel agent guide

## Critical rules

- Read [architecture](docs/architecture.md) and the [content contract](docs/CONTENT.md) before changing the system. Follow [Ahara integration](https://github.com/chris-arsenault/ahara/blob/main/INTEGRATION.md) and [engineering standards](https://github.com/chris-arsenault/ahara-standards/blob/main/standards/README.md).
- Keep subject knowledge in PostgreSQL. Keep images and larger files in the media bucket, uploaded through `create_upload` and linked by address. Ship schema-only migrations and use synthetic test fixtures. Keep curriculum, private records, exports and credentials out of the repository.
- Preserve per-revision attribution, pinned attempts, answer redaction until submission or reveal, and learner evidence provenance. Restrict explicit answer reads, author reviews, a lesson's instructional design and a path's authoring emphasis to authors.
- Keep HTTP, Lambda and MCP educational operations at parity through `Application`. Preserve direct publication, transactional batch writes and revision checks. Keep `orient`, `guide`, tool schemas and structured recovery hints aligned.
- Use the shared ALB JWT validation, Cognito and Ahara Auth CIMD for hosted access. Keep `pathiel serve` loopback-only. Use `lambda_http` in production and rustls with ring and the embedded RDS CA bundle for RDS.
- Use pnpm for the frontend. Run both verification commands below. Deploy only with explicit authorization.

## Read first

Pathiel connects learning paths, a shared educational library and assessments. External tutors use MCP to work with the same learning history as the web workspace.

| Topic | Reference |
| --- | --- |
| Orientation | [Quickstart](README.md) · [Documentation index](docs/README.md) |
| Architecture patterns | [Architecture](docs/architecture.md) · [Decision records](docs/adr/README.md) |
| Publication | [Content contract](docs/CONTENT.md) |
| Question authoring and independent review | [Assessments](docs/assessments.md) |
| Learner records | [Tutoring](docs/tutoring.md) |
| Local services and hosted access | [Development](docs/development.md) |
| Product scope | [Backlog](docs/backlog.md) · [Changelog](CHANGELOG.md) |

## Code map

| Path | Responsibility |
| --- | --- |
| `backend/src/application.rs` | Dispatch, roles, input handling and attribution |
| `backend/src/main.rs` · `backend/src/lambda_api.rs` · `backend/src/mcp.rs` | Local CLI and HTTP, hosted HTTP and MCP adapters |
| `backend/src/domain.rs` · `backend/src/content.rs` · `backend/src/deletion.rs` | Document contract, publication and withdrawal |
| `frontend/src/markdownBlocks.spec.json` · `backend/src/markdown_blocks.rs` · `backend/src/guide_blocks.rs` · `frontend/src/blockViews.ts` | Block vocabulary of authored Markdown, its publication checks, its guide entries and its browser views |
| `backend/src/instructional_design.rs` · `frontend/src/instructionalDesign.spec.json` · `frontend/src/InstructionalDesignEditor.tsx` | A lesson's instructional design: its questions, publication checks and guide, and its section of the lesson form |
| `backend/src/composition.rs` · `backend/src/assessment.rs` · `backend/src/question_reviews.rs` | Selection, attempts and shared author feedback |
| `backend/src/learner.rs` · `backend/src/guide.rs` | Personal state and on-demand guidance |
| `backend/src/path_connections.rs` · `frontend/src/pathGroups.ts` · `frontend/src/PathList.tsx` | Order and relations between paths, and the grouped path lists |
| `backend/src/uploads.rs` · `infrastructure/terraform/media.tf` · `frontend/src/UploadControl.tsx` | Presigned uploads, the media bucket and its distribution, and the upload control in the forms |
| `backend/src/widget_compiler.rs` · `frontend/src/widgetRuntime/` | Widget compilation and browser SDK |
| `frontend/src/` | React workspace, session, reading, study and authoring views |
| `db/migrations/` · `backend/tests/integration.rs` | PostgreSQL migrations, rollback scripts and integration tests |
| `infrastructure/terraform/` · `platform.yml` | Ahara modules and pipeline configuration |

## Commands

| Command from the repository root | Purpose |
| --- | --- |
| `make ci` | Lint, formatting, type checks, unit tests and Terraform formatting |
| `make test-integration` | PostgreSQL 16 integration tests with Docker |
| `make build` | Build the Lambda and frontend |
| `make deploy` | Run the authorized Ahara deployment |
