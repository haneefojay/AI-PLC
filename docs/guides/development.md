# Development guide

## Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Python | 3.12+ (3.13 pinned in `.python-version`) | uv installs it if missing |
| [uv](https://docs.astral.sh/uv/) | latest | Python dependencies and virtual environment |
| Node.js | 22+ | |
| [pnpm](https://pnpm.io/) | 10+ | `corepack enable` installs the pinned version |
| Docker | with Compose v2 | Postgres, Redis, and later the PLC runtime |
| make | optional | every target maps to a command below |

8 GB of RAM is enough: run the web app and API on the host and only the data services in
Docker.

## First-time setup

```sh
git clone https://github.com/haneefojay/AI-PLC.git
cd AI-PLC
git config user.name  "Ojutalayo Haneef Abiola"
git config user.email "112475990+haneefojay@users.noreply.github.com"

uv sync --all-packages                                      # Python workspace
uvx library-skills install --skill fastapi --yes --claude   # link the FastAPI skill
pnpm install                                                # web workspace
./scripts/setup-git-hooks.sh                                # commit and push checks
cp .env.example .env                                        # set POSTGRES_PASSWORD and the URL
```

`make setup` runs the same steps except the `git config` and `.env` lines.

## Running locally

```sh
docker compose up -d --wait               # Postgres on 5432, Redis on 6379
cd apps/api && uv run fastapi dev         # API on http://localhost:8000 (docs at /docs)
uv run python -m aiplc_worker             # worker (from the repository root)
pnpm dev:web                              # web app on http://localhost:3000
```

Stop services with `docker compose down` (data is kept in Docker volumes).

## Checks

| What | Command |
| --- | --- |
| Everything CI runs | `make check` |
| Python lint and format | `uv run ruff check .` and `uv run ruff format --check .` |
| Python types | `uv run pyright` |
| Python tests | `uv run pytest` (integration tests: `uv run pytest -m integration`) |
| Web lint, types, tests | `pnpm lint`, `pnpm typecheck`, `pnpm test` |
| Web production build | `pnpm build` |
| Format everything | `make format` |
| Web end-to-end tests (Playwright, production build) | `make e2e` (first run: `pnpm --filter @aiplc/web exec playwright install chromium`) |
| Export the OpenAPI document and regenerate TypeScript contracts after API changes | `make openapi` (CI fails if either is stale) |

## Working on the code

- Branch from `main` with an allowed prefix (`feature/`, `fix/`, …) and follow
  [CONTRIBUTING.md](../../CONTRIBUTING.md).
- Adding a Python dependency: `uv add --package aiplc-<name> <dependency>` (keeps
  `uv.lock` in sync).
- Adding a web dependency: `pnpm --filter @aiplc/web add <dependency>`.
- Adding a Python package: create `packages/<name>` with `pyproject.toml`,
  `src/aiplc_<name>/` and `tests/`, then add it to `[tool.uv.sources]` in the root
  `pyproject.toml`.
- UI work: read `.claude/skills/ai-plc-ui/SKILL.md` first.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `commit-msg: rejected` | Use Conventional Commits; remove co-author trailers |
| `pre-push: commits are not authored…` | Set `user.name` and `user.email` as above, then amend the unpushed commits |
| `required variable POSTGRES_PASSWORD is missing` | Create `.env` from `.env.example` and set `POSTGRES_PASSWORD` |
| Port 5432 or 6379 in use | Stop the other Postgres/Redis, or change the host port in `compose.yaml` and `.env` |
| `.claude/skills/fastapi` is a broken link | Run `uv sync --all-packages`, then the `library-skills` command above |
| Windows: symlinks checked out as text files | Enable Developer Mode and `git config core.symlinks true`, then re-clone; or use WSL 2 |
