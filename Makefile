# Developer shortcuts. Every target maps to a plain command documented in
# docs/guides/development.md, so the Makefile is optional.

.PHONY: help setup services services-down migrate seed api worker run-worker long-run-worker site-worker site-web site-check site-link-test web lint lint-imports format typecheck test e2e openapi contracts check \
	compiler-image sandbox-image sandbox-requirements plc-certs plc-up plc-down integration integration-tasks rig-times integration-runs tc6-schema

# Pinned in packages/plc/src/aiplc_plc/pins.py; change both together.
COMPILER_IMAGE ?= aiplc/strucpp:1.0.0
# The run sandbox driver (ADR-0016); AIPLC_SANDBOX_IMAGE must name the same tag.
SANDBOX_IMAGE ?= aiplc/sandbox:0.8.0
# Behind a TLS-intercepting proxy: make compiler-image EXTRA_CA=/path/to/ca.pem
EXTRA_CA ?=
comma := ,

help:            ## List targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

setup:           ## Install dependencies and Git hooks
	uv sync --all-packages
	uvx library-skills install --skill fastapi --yes --claude
	pnpm install
	./scripts/setup-git-hooks.sh

services:        ## Start Postgres, Redis and Mailpit
	docker compose up -d --wait

migrate:         ## Apply database migrations (Alembic)
	cd packages/core && uv run alembic upgrade head

seed:            ## Create demo data (idempotent; never in production)
	uv run python -m aiplc_api.seed

services-down:   ## Stop local services
	docker compose down

api:             ## Run the API with reload
	cd apps/api && uv run fastapi dev

worker:          ## Run the job worker and both run workers (Ctrl-C stops them)
	trap 'kill 0' INT TERM; uv run python -m aiplc_worker & uv run python -m aiplc_worker runs & uv run python -m aiplc_worker long-runs & wait

run-worker:      ## Run only the run worker (needs Docker and make sandbox-image)
	uv run python -m aiplc_worker runs

long-run-worker: ## Run only the worker for long runs on real process times
	uv run python -m aiplc_worker long-runs

site-worker:     ## At the rig: deploy approved programs and stop them (docs/specs/deploy-protocol.md)
	uv run python -m aiplc_worker site

site-web:        ## At the rig: run the built web app (after pnpm --filter @aiplc/web build) so that approvals are accepted
	pnpm --filter @aiplc/web start:site

site-link-test:  ## At the rig: try the link to the I/O board, nothing wired (docs/guides/rig-serial-test.md)
	uv run python -m aiplc_worker site-link-test $(if $(SECONDS_LONG),--seconds $(SECONDS_LONG))

site-check:      ## At the rig: say what is not ready
	uv run python -m aiplc_worker site-check

web:             ## Run the web app
	pnpm dev:web

lint: lint-imports  ## Lint Python and TypeScript
	uv run ruff check .
	uv run ruff format --check .
	pnpm lint
	pnpm format:check

lint-imports:    ## Check the backend module boundaries (import-linter, ADR-0017)
	uv run lint-imports

format:          ## Format all code
	uv run ruff format .
	uv run ruff check --fix .
	pnpm format

typecheck:       ## Type-check Python and TypeScript
	uv run pyright
	pnpm typecheck

test:            ## Run unit tests
	uv run pytest
	pnpm test

e2e:             ## Run the web end-to-end tests (production build)
	pnpm test:e2e

openapi:         ## Export the OpenAPI document and regenerate TS contracts (commit both)
	uv run python -m aiplc_api.export_openapi
	pnpm contracts:generate

contracts:       ## Regenerate TypeScript contracts from the OpenAPI document
	pnpm contracts:generate

compiler-image:  ## Build the pinned STruC++ compile sandbox image
	docker build -t $(COMPILER_IMAGE) $(if $(EXTRA_CA),--secret id=extra_ca$(comma)src=$(EXTRA_CA)) infra/images/strucpp

sandbox-image:   ## Build the run sandbox driver image (ADR-0016)
	docker build -f infra/images/sandbox/Dockerfile -t $(SANDBOX_IMAGE) $(if $(EXTRA_CA),--secret id=extra_ca$(comma)src=$(EXTRA_CA)) .

sandbox-requirements: ## Re-export the sandbox image's pinned dependencies from uv.lock
	uv export --package aiplc-simulator --no-dev --frozen --no-emit-workspace --no-header -o infra/images/sandbox/requirements.txt

plc-certs:       ## Create the OpenPLC runtime's self-signed dev certificate (once)
	./scripts/plc-dev-certs.sh

plc-up: plc-certs  ## Start OpenPLC Runtime v4 (compose profile plc)
	docker compose --profile plc up -d --wait openplc-runtime

plc-down:        ## Stop OpenPLC Runtime v4
	docker compose --profile plc stop openplc-runtime

integration:     ## Run the PLC toolchain integration tests; K="wastewater" picks some (needs compiler-image and plc-up)
	uv run pytest -m integration --ignore=apps/api/tests/modules/runs/integration \
	  --ignore=packages/core/tests/modules/evaluation $(if $(K),-k "$(K)")

integration-tasks: ## Run the benchmark tasks' programs on the real runtime (needs compiler-image and plc-up)
	uv run pytest -m integration packages/core/tests/modules/evaluation

rig-times:       ## Check the rig plant's golden program at real process times, about 75 min (needs plc-up)
	uv run aiplc-sim check-reference --plant wastewater-rig

integration-runs: ## Run the run sandbox integration tests (needs services, compiler-image, sandbox-image)
	uv run pytest -m integration apps/api/tests/modules/runs/integration

tc6-schema:      ## Download the PLCopen TC6 schema for the export tests (not committed)
	./scripts/fetch-tc6-schema.sh

skills-check:    ## Fail if the FastAPI skill is not installed
	./scripts/check-fastapi-skill.sh

check: skills-check lint typecheck test  ## Everything CI runs
	uv run python -m aiplc_api.export_openapi --check
	pnpm contracts:check

.PHONY: load-local
load-local:  ## Real sandbox burst on disposable test services (POOL_SIZE=1 or 2)
	uv run pytest -m integration -s apps/api/tests/modules/runs/integration/load.py

.PHONY: backup-local backup-daily verify-backup
backup-local:  ## Dump Compose Postgres and verify an isolated restore
	uv run python scripts/local_backup.py

backup-daily:  ## Run the backup and restore drill every day while this process is running
	uv run python scripts/local_backup.py --daily

verify-backup:  ## Verify a previously saved dump (DUMP=var/backups/...)
	uv run python scripts/local_backup.py --verify "$(DUMP)"

OPERATIONS = docker compose -f compose.yaml -f compose.operations.yaml --profile monitoring
.PHONY: monitoring monitoring-down test-alerts
monitoring:  ## Loopback-only Prometheus and Grafana. Set GRAFANA_ADMIN_PASSWORD first.
	@test -n "$$GRAFANA_ADMIN_PASSWORD" || (echo "Set GRAFANA_ADMIN_PASSWORD"; exit 1)
	mkdir -p var/metrics
	chmod 755 var/metrics
	chmod 644 infra/ops/*.yml infra/ops/dashboard.json
	$(OPERATIONS) up -d metrics prometheus grafana

monitoring-down:  ## Stop only the optional monitoring services
	$(OPERATIONS) stop grafana prometheus metrics

test-alerts:  ## Exercise alert rules against synthetic time series
	$(OPERATIONS) run --rm --no-deps --user 0 --entrypoint /bin/promtool -v "$(CURDIR)/infra/ops:/rules:ro" -w /rules prometheus test rules alert-test.yml
