# Pathiel

Pathiel is a personal learning workspace where you can follow a branching course, explore connected readings, take assessments and resume a discussion with another tutor.

*From pāṭha — lesson, reading.*

## Quickstart

Use Rust with edition 2024 support, Node.js 24, pnpm and Docker Compose. From the repository root, start PostgreSQL and the local API.

```sh
make db-up
export DATABASE_URL=postgres://pathiel:pathiel@127.0.0.1:5432/pathiel
make backend
```

In a second terminal, start the web workspace.

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm run build:widget-runtime
pnpm run dev
```

Open [the local workspace](http://127.0.0.1:5173). The loopback server starts as a local author. A fresh library is empty. Switch to **Author** to add material or [import the example package](docs/development.md#move-a-collection). Switch back to **Learner** to study it.

## Architecture and deployment

The React workspace and MCP clients use the same Rust application services. PostgreSQL stores the published library, its revisions and each learner's records. The [shared CI workflow](.github/workflows/ci.yml) handles Ahara deployment from `main`. See [deployment and access](docs/development.md#hosted-application) for the manual entry point and infrastructure.

## Documentation

| I want to… | Start here |
| --- | --- |
| Understand the system | [Architecture](docs/architecture.md) · [Decisions](docs/adr/README.md) |
| Publish a lesson or interactive widget | [Content contract](docs/CONTENT.md) |
| Build an assessment or run a blind review | [Assessments and question review](docs/assessments.md) |
| Continue a learning session over MCP | [Tutoring](docs/tutoring.md) |
| Run checks or change code | [Development](docs/development.md) · [Agent guide](AGENTS.md) |
| Browse the project | [Documentation index](docs/README.md) · [Changelog](CHANGELOG.md) · [Backlog](docs/backlog.md) |
