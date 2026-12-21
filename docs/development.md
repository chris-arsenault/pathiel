# Development and deployment

## Local workspace

Follow the [quickstart](../README.md#quickstart) from the repository root. Docker Compose binds PostgreSQL to loopback and keeps its data in a named volume. The CLI applies migrations on startup. A fresh database opens with an empty library.

The [local server](../backend/src/main.rs) binds to loopback and trusts a process-local identity. Keep it private to the machine. Vite proxies `/api` and `/health` to the backend. Connect a local MCP client directly to `http://127.0.0.1:8080/mcp`. A local server has no file storage, so `create_upload` answers `uploads_unavailable`. Setting `MEDIA_BUCKET`, `MEDIA_BASE_URL` and `AWS_REGION` beside AWS credentials for a bucket gives it one.

### Check the connection

```sh
curl -fsS http://127.0.0.1:8080/health
curl -fsS http://127.0.0.1:8080/api/operations/orient \
  -H 'Content-Type: application/json' -d '{}'
```

The health response identifies the local runtime. Inspect `actor.can_author` in the second response. The default local identity is an admin. Use `PATHIEL_LOCAL_ROLE=author make backend` to exercise an author grant. To exercise a learner account, restart the backend with `PATHIEL_LOCAL_ROLE=learner make backend`. Use `PATHIEL_LOCAL_ROLE=anonymous` to exercise public access. Set `PATHIEL_LOCAL_LEARNER` to distinguish local accounts.

In the widget editor, a missing runtime file means Vite needs the standalone build. Run `pnpm run build:widget-runtime` in `frontend/` after changing the runtime. The production frontend build includes it.

### Move a collection

Copy the [example package](CONTENT.md#package-transfer) into a local file. From the shell with the local database configured, run the following commands with the file path adjusted to match.

```sh
cd backend
cargo run --bin pathiel -- import /path/to/package.json
cargo run --bin pathiel -- export example-subject > /tmp/pathiel-example.json
```

Open the library and search for **Concept A**. Inspect the exported document and its revision before editing. Keep real exports private because they include answer keys. See [publication and conflict handling](CONTENT.md#publishing-edits).

### Verify changes

| Command from the repository root | Scope |
| --- | --- |
| `make ci` | Clippy, ESLint, formatting, TypeScript, Rust unit tests, Vitest with coverage and Terraform formatting |
| `make test-integration` | Rust integration tests against disposable PostgreSQL 16 containers using Docker |
| `make build` | Release Lambda with Cargo Lambda and production frontend with pnpm |
| `make db-down` | Stop the Compose database and retain the volume |

The integration tests create their own databases. Run them directly with Docker available. They exercise the HTTP and MCP adapters together, including roles, answer visibility, publication and history.

## Hosted application

The [CI workflow](../.github/workflows/ci.yml) invokes Ahara's shared pipeline. [platform.yml](../platform.yml) declares the migration directory and Lambda artifact. The [deployment script](../scripts/deploy.sh) builds the Lambda and frontend, applies migrations and runs Terraform. `make deploy` invokes it and changes live infrastructure. Use it only for an authorized deployment in the configured Ahara environment.

The [Follow main workflow](../.github/workflows/follow-main.yml) runs twice an hour. When Voltaflora or Arconis has a new commit on main that passed its CI, the workflow updates the lockfile, runs the frontend checks, pushes to main and starts the CI workflow, which deploys.

The [platform integration guide](https://github.com/chris-arsenault/ahara/blob/main/INTEGRATION.md) and [engineering standards](https://github.com/chris-arsenault/ahara-standards/blob/main/standards/README.md) describe the shared platform. Sulion uses `with-cred --` for commands that need secrets. Other installations supply credentials through their environment.

| Surface | Configuration |
| --- | --- |
| [Web workspace](https://pathiel.ahara.io) | The [website module](../infrastructure/terraform/frontend.tf) serves static assets from S3 and HTML through the platform preview service. Library and path previews use published titles and summaries. Questions and personal routes use the default preview. |
| HTTP API | The [listener rules](../infrastructure/terraform/lambdas.tf) route health checks and public operations separately. Public operations use an anonymous actor. Protected browser requests use shared Cognito access tokens. |
| Remote MCP | Connect to `https://api.pathiel.ahara.io/mcp`. The [edge](../infrastructure/terraform/edge.tf) supports OAuth discovery through Ahara Auth. The shared load balancer validates tokens for the MCP audience. Ahara API keys for Pathiel are exchanged at the edge for protected API and MCP routes. |
| Files | The [media bucket and its distribution](../infrastructure/terraform/media.tf) serve uploads at `https://media.pathiel.ahara.io`. The bucket is private and CloudFront reads it. Lambda receives `MEDIA_BUCKET` and `MEDIA_BASE_URL` and signs upload addresses with its execution role, which may add objects to the bucket and nothing else. |
| Persistence | [Lambda](../backend/src/bin/pathiel_api.rs) uses `lambda_http` and a PostgreSQL pool on shared RDS. [Database setup](../backend/src/db.rs) configures TLS with rustls, ring and the embedded RDS CA bundle. |

The configured owner and subjects with an author grant can publish. Only the configured owner has the admin role and can withdraw paths, topics and lessons. The administration commands `pathiel grant-author` and `pathiel revoke-author` take a subject ID and act on the configured database. Revoking a grant leaves the configured owner's authority intact.

For oversized writes, split independent items into smaller batches. Keep mutually dependent new items together. For large package downloads, request gzip support. The [Lambda adapter](../backend/src/lambda_api.rs) defines request limits and compression behavior.
