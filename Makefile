.PHONY: ci lint fmt typecheck test test-integration terraform-fmt-check build deploy db-up db-down seed backend frontend

# Mirrors the shared workflow at chris-arsenault/ahara/.github/workflows/ci.yml.
# Keep these targets in sync with that workflow.
ci: lint fmt typecheck test terraform-fmt-check

lint:
	cd backend && CARGO_TARGET_DIR=target-clippy cargo clippy --all-targets -- -D warnings -W clippy::cognitive_complexity
	cd frontend && pnpm exec eslint .

fmt:
	cd backend && cargo fmt -- --check
	cd frontend && pnpm exec prettier --check .

typecheck:
	cd frontend && pnpm exec tsc --noEmit

test:
	cd backend && CARGO_TARGET_DIR=target-cov cargo test --lib
	cd frontend && pnpm exec vitest run --coverage --reporter=default --reporter=junit --outputFile=coverage/junit.xml

test-integration:
	cd backend && cargo test --test integration

terraform-fmt-check:
	terraform fmt -check -recursive infrastructure/terraform/

build:
	cd backend && cargo lambda build --release --bin pathiel-api
	cd frontend && pnpm run build

deploy:
	scripts/deploy.sh

db-up:
	docker compose up -d --wait

db-down:
	docker compose down

seed:
	cd backend && cargo run --bin pathiel -- import ../content/deep-learning/package.json

backend:
	cd backend && cargo run --bin pathiel -- serve

frontend:
	cd frontend && pnpm run dev
