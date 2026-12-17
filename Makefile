# Developer shortcuts. Every target maps to a plain command documented in
# docs/guides/development.md, so the Makefile is optional.

.PHONY: help setup services services-down api worker web lint format typecheck test openapi check

help:            ## List targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

setup:           ## Install dependencies and Git hooks
	uv sync --all-packages
	uvx library-skills install --skill fastapi --yes --claude
	pnpm install
	./scripts/setup-git-hooks.sh

services:        ## Start Postgres and Redis
	docker compose up -d --wait

services-down:   ## Stop local services
	docker compose down

api:             ## Run the API with reload
	cd apps/api && uv run fastapi dev

worker:          ## Run the worker
	uv run python -m aiplc_worker

web:             ## Run the web app
	pnpm dev:web

lint:            ## Lint Python and TypeScript
	uv run ruff check .
	uv run ruff format --check .
	pnpm lint
	pnpm format:check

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

openapi:         ## Export the API's OpenAPI document (commit the result)
	uv run python -m aiplc_api.export_openapi

check: lint typecheck test  ## Everything CI runs
	uv run python -m aiplc_api.export_openapi --check
