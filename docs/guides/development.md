# Development guide

## Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Python | 3.12+ (3.13 pinned in `.python-version`) | uv installs it if missing |
| [uv](https://docs.astral.sh/uv/) | latest | Python dependencies and virtual environment |
| Node.js | 22+ | |
| [pnpm](https://pnpm.io/) | 10+ | `corepack enable` installs the pinned version |
| Docker | with Compose v2 | Postgres, Redis, Mailpit, the compiler sandbox, the run sandbox and the PLC runtime |
| make | optional | every target maps to a command below |

8 GB of RAM is enough: run the web app and API on the host and only the data services in
Docker.

## Windows quick start

With Docker Desktop running Linux containers, run this from the repository root in PowerShell.

```powershell
.\dev.bat
```

Leave the terminal open and visit [Zoralogic](http://localhost:3000). The first launch can take
several minutes. It syncs the Python workspace, installs web dependencies if Next.js is absent,
creates a local `.env` from the example if absent, starts Postgres, Redis and Mailpit, prepares
the pinned compiler, simulator and OpenPLC images, applies migrations, and starts the API,
both workers and Next.js. The readiness message requires [the web proxy](http://localhost:3000/api/ready)
to report a working database and Redis. Account emails arrive in [Mailpit](http://localhost:8025).
PLC verification starts isolated containers on demand. No standalone PLC is required.

- Stop any previous servers on ports 3000 and 8000 first. Press Ctrl+C or run `.\dev.bat stop`
  from another terminal to stop the app and workers after your simulations finish.
  Docker services remain available. Use `docker compose down` to stop Compose services.
- The launcher leaves existing `.env` files intact. Set `POSTGRES_PASSWORD` before starting if
  you already copied a blank template. By default it uses the Compose database. To reuse a
  separate local Postgres container, set `WINDOWS_POSTGRES_CONTAINER` in `.env` to its name.
  It must have an `aiplc` user and database, a matching `POSTGRES_PASSWORD` in its container
  environment and a loopback port mapping. This container is independent of Compose.
- The launcher uses IPv4 loopback for the local services and the current project image pins.
  It allows 45 seconds for a cold Docker compilation and 30 seconds for worker Redis reads.
  If a stream read times out or loses its connection, the worker logs `queue.read_retry`
  and retries after 1, 2, 4, 8, 16 and then 30 seconds between attempts. A delivery resets
  the delay. Repeated warnings warrant checking `docker compose ps` and
  `docker compose exec redis redis-cli ping`. The API readiness check does not test workers.
  Winloop lets psycopg watch sockets while the run worker streams Docker subprocess output.
  Use the pinned Python 3.13 environment. After web dependency changes run
  `pnpm install --frozen-lockfile`. Restart after Python code changes.
- To check the complete path, open a project, select Motor start/stop, paste
  [the reference program](../../plants/motor-start-stop/golden.st) in Program and choose Run.
  All three scenarios should pass. The [no-latch variant](../../plants/motor-start-stop/known-bad/no-latch.st)
  should fail assertion A2.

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
make services                             # Postgres 5432, Redis 6379, Mailpit 1025 (inbox on 8025)
make migrate                              # apply database migrations (Alembic)
make seed                                 # optional: demo user, organisations, projects, runs
make api                                  # API on http://localhost:8000 (docs at /docs)
make worker                               # the workers: account emails, verification runs, long runs
pnpm dev:web                              # web app on http://localhost:3000
```

At the rig, or with the simulated board, four more commands exist: `make site-check`, `make site-worker`,
`uv run aiplc-sim board --plant wastewater-rig`, and the web app at the rig: `make site-web` after a build, or
`pnpm --filter @aiplc/web dev:site`. **Approvals work only through that web app**, because it proves to the API that the
browser is on this computer. The [serial test](rig-serial-test.md) explains the settings.

Stop services with `docker compose down` (data is kept in Docker volumes).

- **One origin.** Use the web app at `http://localhost:3000`: it proxies `/api/*` to the API
  (`AIPLC_API_ORIGIN`, read when `next dev` or `next build` starts), so the session cookie is
  first-party and no CORS is involved (ADR-0013). Browser requests that change state must come
  from an origin in `AIPLC_TRUSTED_ORIGINS`.
- **Email.** The worker sends account emails (verification, reset, invitations) to Mailpit; read
  them at http://127.0.0.1:8025. Without `make worker` they wait in the Redis queue.
- **Settings** are read from the repository's `.env` whatever directory a command runs in.
  `AIPLC_SESSION_COOKIE_SECURE=false` is needed over plain http. `AIPLC_SECRETS_KEY` may stay
  empty in development (a fixed development key is used, with a warning); production requires it.
- **Seed.** `make seed` prints the demo user's password once (or uses `AIPLC_SEED_PASSWORD`)
  and the link of a pending invitation, and queues two verification runs in each of the "Wastewater
  treatment (SBR)" and "Motor start/stop" projects (the golden program and a known-bad one). The
  run worker executes them for real, in about 9 minutes: in each project one ends `passed`, the
  other `failed`. Running it again changes nothing. The [demonstration guide](demo.md) uses them.
- **Compiles need a session.** Sign in (the seed user, or an account you register and verify
  through Mailpit) before using the playground. The anonymous development flag was removed in F3.

### Platform administration

Run `uv run aiplc-admin` on the server with the API's environment and migrations. Restrict
shell access to trusted operators. The command records the operating-system user for changes
and searches. Use a short ticket reference as the reason (1–200 characters). Keep credentials
and customer content out of reasons. Read commands print JSON.

```sh
uv run aiplc-admin list-staff
uv run aiplc-admin grant-role operator@example.com support --reason "Duty rota 245"
uv run aiplc-admin revoke-role operator@example.com --reason "Rota ended 245"
uv run aiplc-admin overview
uv run aiplc-admin audit --event-type admin.user.suspended
uv run aiplc-admin suspend-user member@example.com --reason "Incident 316"
uv run aiplc-admin reactivate-user member@example.com --reason "Resolved 316"
uv run aiplc-admin revoke-sessions member@example.com --reason "Lost laptop 402"
uv run aiplc-admin revoke-sessions --all --confirm "revoke all sessions" --reason "Incident 403"
uv run aiplc-admin pause ai --confirm "pause ai" --reason "Budget review 581"
uv run aiplc-admin resume ai --confirm "resume ai" --reason "Allocation approved 581"
uv run aiplc-admin pause runs --confirm "pause runs" --reason "Maintenance 582"
uv run aiplc-admin resume runs --confirm "resume runs" --reason "Maintenance complete 582"
```

- To provision the first administrator, verify the email and enrol TOTP on an active account.
  Use `administrator` in place of `support` in the grant command. Cancel any outstanding MFA
  recovery first. Change roles by revoking the existing role before granting the new one.
  Only the CLI can manage roles or suspend a staff account. Check the next audit page with
  `--cursor` and filter by actor or subject with `--user-id`.
- Global revocation from the CLI ends **every** session. The web action keeps the operator's
  current session. Pausing runs stops intake. Pausing AI also stops the next model call on
  running jobs. Check the overview before resuming either switch.
- The [admin API](../specs/admin.md) requires a recent MFA proof. For an additional network
  restriction set e.g. `AIPLC_ADMIN_ALLOWED_NETWORKS=["10.0.0.0/24","192.0.2.18/32"]`.
  Include the proxy and every client hop. Use only behind an ingress that records the actual
  client address and prevents direct access to the API. An empty list disables this extra check.
- Set registration to `invitation` for private beta. Send invites from an administrator account.
  A new link replaces the previous one for that address. The recipient must register within
  seven days and verify their email. `closed` also refuses outstanding links.
- Keep the mail worker running for notifications and the once-a-minute recovery check. To
  handle a lost authenticator and recovery codes, start recovery from the user's account.
  The user proves control of their email and password. They can cancel by email for 24 hours.
  Administrators can cancel pending requests too. Staff never handle a customer's code.

For development only, `make seed` creates `administrator@zoralogic.example` and
`support@zoralogic.example`, plus a suspended user and personal organisation. The seed prints
each new staff account's authenticator secret once. For the live browser fixture, set
`AIPLC_SEED_PASSWORD` **before** seeding and export the printed
`AIPLC_SEED_ADMINISTRATOR_TOTP` and `AIPLC_SEED_SUPPORT_TOTP` in the test shell. Keep these
out of logs and version control. With the API, mail worker and Mailpit running, allow the
browser test origin (`http://localhost:3100`) and run

```sh
AIPLC_API_URL=http://localhost:8000 pnpm --filter @aiplc/web exec playwright test admin.live.spec.ts
```

Run the P13 console walkthrough separately, after all other browser tests. Use only a
disposable development database with the default seed, both switches on and the same
three seed variables exported. The test creates a project, suspends and restores the demo
user, pauses and resumes AI and new runs, and revokes **every other session**, including
support sessions. The project and audit records remain. Allow a new 30-second authenticator
window between staff sign-ins.

```sh
AIPLC_API_URL=http://localhost:8000 AIPLC_P13_TEST=1 \
  pnpm --filter @aiplc/web exec playwright test admin-console.p13.spec.ts --workers=1
```

### PLC toolchain (compiler and runtime)

The compile endpoint (`POST /v1/toolchain/compile`) runs STruC++ in a throwaway container from
a locally built image. OpenPLC Runtime v4 runs under the compose profile `plc`. Both need
Docker; nothing else in the stack does.

```sh
# On slow Docker VFS development hosts only, export AIPLC_DEV_CONTAINER_TIMEOUT_SECONDS=600
# before starting the API and workers. This extends compiler and sandbox startup deadlines.
make compiler-image                       # builds aiplc/strucpp:1.0.0 (once per version)
make plc-up                               # dev TLS certificate, then the runtime on 127.0.0.1:8443
make integration                          # compile sandbox and runtime end-to-end tests
make integration K="not wastewater"       # some of them; the wastewater plant takes about 20 minutes
make integration-tasks                    # the benchmark tasks' programs (about 20 minutes)
make plc-down
```

- Set `AIPLC_PLC_RUNTIME_PASSWORD` in `.env` first. On a fresh runtime the adapter creates
  that account, so whoever reaches it first is its admin: keep the port on loopback.
- `make plc-certs` (run by `make plc-up`) writes `var/plc-certs/runtime.crt` and `runtime.key`
  (Git-ignored). The adapter verifies the runtime against that certificate.
- Behind a TLS-intercepting proxy, pass its CA to the image build:
  `make compiler-image EXTRA_CA=/path/to/ca.pem`. Verification stays on.
- The end-to-end test serves a Modbus test plant from the test process. The runtime reaches it
  through `host.docker.internal`; set `AIPLC_IT_PLANT_HOST` if your Docker host maps it
  differently.

### Verification runs (run worker and sandbox)

Runs (`POST /v1/runs`) are executed by the run worker, the only process that uses Docker for
them ([ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md)). Each run gets its own sandbox
pair: the `aiplc/sandbox` driver (plant simulator) and the pinned OpenPLC runtime, with no
network but loopback. The compose runtime above is not used by runs.

```sh
make compiler-image sandbox-image         # once per version; pull the runtime with make plc-up
make worker                               # job worker and both run workers together
make run-worker                           # or the run worker alone
make integration-runs                     # runs on real containers (about 25 minutes)
```

- **Long runs** on a plant with real process times (`wastewater-rig`, about 75 min) have their own worker
  (`make long-run-worker`, part of `make worker`), so other runs never wait for one
  ([`runs.v1`](../specs/runs.md) §12).
- One run at a time per run worker; `AIPLC_RUN_WORKER_PROCESSES` sets how many. A run pair
  needs about 900 MB with the compiler, so keep one on an 8 GB laptop.
- Quotas: `AIPLC_RUNS_CONCURRENT_LIMIT` (default 1) and `AIPLC_RUNS_DAILY_LIMIT` (default 50)
  per user; per-user and per-organisation overrides live in `usage_limits`.
- The run worker refuses to start unless the run stream's idle timeout
  (`AIPLC_RUN_IDLE_TIMEOUT_SECONDS`, default the cap plus 300 s) exceeds
  `AIPLC_RUN_TIME_LIMIT_MAX_SECONDS`.
- Sandbox containers are labelled `io.zoralogic.run`; `docker ps --filter label=io.zoralogic.run`
  shows them, and the run worker's maintenance removes those of its own database whose run has finished.

## Checks

| What | Command |
| --- | --- |
| Everything CI runs | `make check` |
| Python lint and format | `uv run ruff check .` and `uv run ruff format --check .` |
| Python types | `uv run pyright` |
| Backend module boundaries (ADR-0017) | `make lint-imports` (`uv run lint-imports`) |
| Python tests | `uv run pytest` (needs Postgres and Redis: `make services`; integration tests are deselected) |
| Migrations match the models | `cd packages/core && uv run alembic check` |
| PLCopen XML schema tests | `make tc6-schema` once (downloads the official schema), then `uv run pytest packages/ladder/tests/export`; skipped without it, CI always runs them |
| Docker integration tests | `make integration` (needs `make compiler-image` and `make plc-up`) |
| Run sandbox integration tests | `make integration-runs` (needs `make services`, `make compiler-image sandbox-image` and the runtime image) |
| Benchmark tasks on the real runtime | `make integration-tasks` (as `make integration`; the benchmark itself: [`benchmark/README.md`](../../benchmark/README.md)) |
| Web lint, types, tests | `pnpm lint`, `pnpm typecheck`, `pnpm test` |
| Web production build | `pnpm build` |
| Format everything | `make format` |
| Web end-to-end tests (Playwright, production build) | `make e2e` (first run: `pnpm --filter @aiplc/web exec playwright install chromium`) |
| Live end-to-end tests against the real API (Playwright) | Build the compiler image; `make services migrate`; `AIPLC_SEED_PASSWORD=<any> make seed`; start the API with `AIPLC_TRUSTED_ORIGINS='["http://localhost:3100"]'` and `make worker`; then `AIPLC_API_URL=http://localhost:8000 AIPLC_SEED_PASSWORD=<same> pnpm --filter @aiplc/web exec playwright test live` (skipped when `AIPLC_API_URL` is unset; CI runs them in the Docker integration job). Sign-up and email checks read Mailpit at `AIPLC_MAILPIT_URL` (default http://localhost:8025) |
| Live run workspace tests (about 6 minutes of real runs) | As above, plus `make compiler-image sandbox-image`, the runtime image and both workers (`make worker`); add `AIPLC_RUN_WORKER=1` and run `playwright test runs.live` (skipped without it; CI runs them in the `runs-browser` job) |
| Live wastewater demonstration (about 8 minutes) | As the live run workspace tests, with the API and the run worker started with `AIPLC_AI_FAKE=true`; set `AIPLC_AI_FAKE=true` for the test too and run `playwright test demo.live` (CI: the same job, on its own machine) |
| Live deployment to a simulated motor | Follow the [isolated site guide](simulated-deployment.md). Requires a fresh test site and the site web server. |
| Playwright with an already-installed Chromium | Set `PLAYWRIGHT_CHROMIUM_PATH` to its executable |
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

### Adding a backend module

Backend features are modules of the modular monolith
([ADR-0017](../adr/0017-modular-monolith-backend.md), [architecture overview](../architecture/overview.md#backend-structure)).
For a new module `<name>`:

1. Record where it sits in the dependency order (the ADR that introduces it, or the phase's
   implementation notes). It may use only modules listed before it.
2. Create `packages/core/src/aiplc_core/modules/<name>/` with only the files it needs:
   `__init__.py` (the public interface; it imports its own `models.py` and `emails.py`, which
   register its tables and email templates), `emails.py` (a template enum passed to
   `register_templates`), `module.py`
   (`build(kernel, <upstream modules>) -> <Name>Module`), `api.py` (routers, no business logic),
   `schemas.py` (Pydantic API models), `service.py` or `services/`, `models.py` (the tables it owns;
   its docstring lists every foreign key to another module's table with its `ON DELETE`),
   `deps.py`, `jobs.py` (`register(queue)`), `errors.py`, `hooks.py`, `templates/`, `data/`.
3. Other code imports only `aiplc_core.modules.<name>`, never its submodules. Read or write another
   module's tables only through that module's public services; pass the `UnitOfWork` to keep one
   transaction.
4. Wire it in `aiplc_core/modules/__init__.py` (`Modules`, `build_modules`, `register_jobs`), and
   mount its routers in `apps/api/src/aiplc_api/main.py`.
5. Add its layer and a `protected` contract to `[tool.importlinter]` in the root `pyproject.toml`
   (and to the independence contract if it must not see its siblings). Every `ignore_imports`
   entry needs a comment with its reason.
6. Tables: add an Alembic revision (`cd packages/core && uv run alembic revision --autogenerate`)
   and check it by hand. New tables are named so their owner is obvious.
7. Tests: `packages/core/tests/modules/<name>/` for logic, `apps/api/tests/modules/<name>/` for
   HTTP behaviour through the assembled app.
8. `make check` (includes `make lint-imports`) and, for API changes, `make openapi`.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `commit-msg: rejected` | Use Conventional Commits; remove co-author trailers |
| `pre-push: commits are not authored…` | Set `user.name` and `user.email` as above, then amend the unpushed commits |
| `required variable POSTGRES_PASSWORD is missing` | Create `.env` from `.env.example` and set `POSTGRES_PASSWORD` |
| Port 5432 or 6379 in use | Stop the other Postgres/Redis, or change the host port in `compose.yaml` and `.env` |
| Tests fail with `connection refused` on 5432 or 6379 | Start the services (`make services`); point the tests elsewhere with `AIPLC_TEST_DATABASE_URL` and `AIPLC_TEST_REDIS_URL` |
| `403 forbidden` "did not come from a trusted origin" | Use the web app's origin, or add yours to `AIPLC_TRUSTED_ORIGINS` |
| Signed in, but the next request answers `401` over http | Set `AIPLC_SESSION_COOKIE_SECURE=false` locally (browsers drop Secure cookies on http) |
| No email arrives in Mailpit | Run `make worker`; check `AIPLC_SMTP_HOST`/`AIPLC_SMTP_PORT` |
| A run stays `queued` | Start the run worker (`make worker` or `make run-worker`); its log says why it refused to start |
| A run ends `error` / `sandbox_error` | `make sandbox-image`, pull the runtime image, and check Docker; the run's `log` events and the worker log give the reason |
| `429 rate_limited` with a `quota` detail on `POST /v1/runs` | The concurrent or daily run quota: wait for the active run, or raise `AIPLC_RUNS_CONCURRENT_LIMIT` / `AIPLC_RUNS_DAILY_LIMIT` locally |
| Live end-to-end tests answer `429 rate_limited` after several local runs | Registration (10 an hour) and sign-in (30 per 10 minutes) are limited per IP (auth spec §9). Wait, or clear the local counters: `docker compose exec redis sh -c "redis-cli --scan --pattern 'aiplc:rl:*' \| xargs -r redis-cli del"` |
| `/ready` answers `503` | Its `details` name the failing check: start Postgres or Redis |
| `.claude/skills/fastapi` is a broken link, or `make check` says the FastAPI skill is missing | Run `uv sync --all-packages`, then the `library-skills` command above. Agent sessions do this at start (`scripts/ensure-fastapi-skill.sh`, run by the hook in `.claude/settings.json`) |
| `compiler image aiplc/strucpp:1.0.0 is missing` | `make compiler-image` |
| Compile endpoint returns 503 `service_unavailable` | Docker is not running, or the compiler image is missing |
| `SELF_SIGNED_CERT_IN_CHAIN` while building the compiler image | Pass your proxy's CA: `make compiler-image EXTRA_CA=…` |
| Windows: symlinks checked out as text files | Enable Developer Mode and `git config core.symlinks true`, then re-clone; or use WSL 2 |
