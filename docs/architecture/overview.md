# Architecture overview

This document describes the system using the [C4 model](https://c4model.com/) levels that
matter here (context and containers), followed by the verification loop, the security model
and the deployment views. Decisions behind each choice are linked to their ADRs.

## 1. System context

```mermaid
flowchart TB
    user([Engineer or student])
    app[Zoralogic<br/>web application and services]
    llm[(AI model provider<br/>Anthropic or OpenAI)]
    vendor[Vendor PLC tools<br/>CODESYS, TIA Portal, Studio 5000]
    site[On-site controller<br/>OpenPLC runtime + I/O board + plant]

    user -->|describes process, confirms spec,<br/>reviews and approves| app
    app -->|prompts and tool calls| llm
    app -->|exported ST / PLCopen XML,<br/>imported by the user| vendor
    app -->|verified program,<br/>after on-site approval| site
```

## 2. Containers

```mermaid
flowchart LR
    subgraph Browser
        web[Web app<br/>Next.js]
    end

    subgraph Backend
        api[API<br/>FastAPI]
        worker[Job worker<br/>account email]
        runworker[Run worker<br/>verification runs]
        db[(PostgreSQL)]
        redis[(Redis<br/>queues, events, limits)]
    end

    strucpp[Compiler container<br/>STruC++, no network]

    subgraph Sandbox["Run sandbox pair (one per run, no network)"]
        sim[Driver<br/>plant simulator]
        runtime[OpenPLC runtime<br/>untrusted program]
    end

    llm[(AI provider)]
    smtp[(SMTP server<br/>Mailpit in development)]

    web <-->|HTTPS REST + WebSocket,<br/>same origin via /api rewrite| api
    api --> db
    api <-->|enqueue runs,<br/>subscribe to events| redis
    worker <-->|dequeue email jobs| redis
    worker --> db
    worker -->|account email| smtp
    runworker <-->|dequeue runs,<br/>publish events| redis
    runworker --> db
    runworker <-->|tool calls, from B5| llm
    runworker -->|compile| strucpp
    runworker <-->|job and trace,<br/>stdin/stdout lines| sim
    sim <-->|Modbus TCP and REST<br/>over loopback| runtime
```

| Container | Responsibility | Code |
| --- | --- | --- |
| Web app | Prompt, spec review, ST editor, ladder view, live plant view, approvals | `apps/web` |
| API | Own authentication service (sessions, verification, reset, MFA; [ADR-0013](../adr/0013-own-authentication-service.md)), organisations, projects, runs; REST and WebSocket; enqueues jobs; never executes generated code | `apps/api` |
| Job worker | Executes queued jobs on `aiplc:jobs` ([ADR-0015](../adr/0015-taskiq-redis-streams-queue.md)): account email (B3) | `apps/worker` (`python -m aiplc_worker`) |
| Run worker | Executes verification runs on `aiplc:runs`, one at a time per process, and is the only process with the Docker socket ([ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md)): claim, compile, sandbox pair, re-judge every trace, store results and report, publish events; every minute it re-enqueues stuck runs, expires lost ones and reaps orphaned containers. The agent loop runs here from B5 | `apps/worker` (`python -m aiplc_worker runs`), `aiplc_core.modules.runs` |
| PostgreSQL | Users, sessions, organisations, memberships, audit events, projects, program versions, runs, run events, results and traces (gzip, SHA-256 checked on every read), usage limits and counters, benchmark results ([ADR-0014](../adr/0014-sqlalchemy-and-alembic.md), [ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md)) | |
| Redis | Job queues (Redis Streams: `aiplc:jobs`, `aiplc:runs`), live run event fan-out (`run:{id}:events`), rate limits (sign-in, compile) and, from B5, spend limits ([ADR-0007](../adr/0007-redis-job-queue-and-separate-worker.md)) | |
| Run sandbox pair | Per run: a trusted driver container (`aiplc/sandbox`: plant simulator and runtime adapter, `--network none`) and the untrusted OpenPLC runtime in its network namespace; both non-root, read-only, no capabilities, with memory, CPU and PID limits ([ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md), [sandbox protocol](../specs/sandbox-protocol.md)) | `packages/simulator` (driver), `aiplc_core.modules.runs.sandbox` |

Shared Python packages: `core` (the kernel and the product modules, below), `agent` (provider
adapters, tools, loop), `ladder` (ladder model and compiler), `simulator` (engine, components,
Modbus link), `plc` (STruC++ and OpenPLC adapters).

### Backend structure

The backend is a modular monolith ([ADR-0017](../adr/0017-modular-monolith-backend.md)): one
codebase, one database, three process types (API, job worker and run worker), divided into modules with boundaries
that import-linter enforces in `make check` and CI.

```mermaid
flowchart TB
    subgraph roots["Composition roots (assemble only)"]
        apiapp["apps/api<br/>app factory, middleware,<br/>error handlers, health"]
        workerapp["apps/worker<br/>registers jobs; run worker<br/>builds the executor"]
    end

    subgraph modules["aiplc_core.modules (one vertical slice each)"]
        evaluation[evaluation]
        exports[exports]
        runs[runs]
        projects[projects]
        organizations[organizations]
        plants[plants]
        ladderapi[ladder]
        toolchain[toolchain]
        usage[usage]
        identity[identity]
        audit[audit]
    end

    kernel["aiplc_core.kernel<br/>config, logging, db, mail, jobs,<br/>rate limits, errors, http"]

    subgraph engines["Engines (framework-free)"]
        plc[aiplc_plc]
        simulator[aiplc_simulator]
        ladder[aiplc_ladder]
        agent[aiplc_agent]
    end

    apiapp --> modules
    workerapp --> modules
    evaluation --> runs
    exports --> runs
    exports --> ladder
    runs --> projects
    runs --> plants
    runs --> toolchain
    runs --> usage
    projects --> organizations
    organizations --> identity
    plants --> identity
    toolchain --> identity
    usage --> audit
    identity --> audit
    modules --> kernel
    plants --> simulator
    toolchain --> plc
    simulator --> plc
```

- **Kernel** (`aiplc_core.kernel`): shared infrastructure with no business rules: settings,
  logging, ids, crypto, the error catalogue, pagination, rate limits, the unit of work, the job
  queue, the database base and session factory, the email outbox, renderer and send job, and the
  generic HTTP pieces (error response models, request metadata, database and settings
  dependencies). `Kernel` (`kernel/app.py`) holds the long-lived resources of one process. The
  kernel never imports a module.
- **Modules** (`aiplc_core.modules.<name>`): each owns its routes, schemas, logic, tables, jobs and
  email templates. Its `__init__.py` is the public interface for product code; importing it registers the
  module's tables and email templates. Modules depend on each other in
  one direction only: `audit` → `identity` → `organizations` → `projects` → `runs`; `plants` and
  `toolchain` use `identity` and their engine; `usage` (limits and counters,
  [ADR-0018](../adr/0018-platform-administration.md)) depends only on the kernel and `audit`;
  `runs` (B4) is the first module allowed to use `projects`, `plants`, `toolchain` and `usage`
  together; `evaluation` (B7, [`benchmark.v1`](../specs/benchmark.md)) drives the agent and `runs` for the
  benchmark, and no module depends on it; `exports` (B8, [`export.v1`](../specs/export.md)) reads programs and verdicts and
  stores nothing. Where a lower module must call a higher one
  (registration creates the personal organisation), the lower one defines a protocol in
  `hooks.py` and `build_modules` injects the implementation.
- **Composition roots**: `apps/api` builds the kernel, calls `build_modules(kernel)` and mounts
  each module's routers; `apps/worker` builds the same kernel and modules and registers the jobs.
  Neither holds business logic.
- **Engines** (`aiplc_plc`, `aiplc_simulator`, `aiplc_ladder`, `aiplc_agent`) import no FastAPI,
  SQLAlchemy or `aiplc_core`, and read no settings. They raise their own errors (`PlcError`,
  `SimulatorError`); the module that wraps an engine maps each one to its API error. The plants
  module also turns the settings into the simulator's `ReferenceToolchain` and owns the `aiplc-sim`
  entry point.
- **Platform administration** ([ADR-0018](../adr/0018-platform-administration.md),
  [admin.v1](../specs/admin.md)). The last module, `admin`, owns `platform_staff`.
  Only it imports the eight `platform.py` interfaces. Each owner checks the staff role and
  records changes with reasons in the same transaction. The API and server CLI share these
  operations. Identity and deployment checks look up the platform role through an injected
  function. Session proofs expire for reads after 30 minutes and TOTP for writes after ten.
  Identity owns registration and recovery. The mail worker checks due requests each minute.
  Runs owns intake and cancellation. Usage owns quota overrides, charges, the AI pause switch
  and budget. Each process reads current policy from PostgreSQL at the point of use.
- **Migrations** stay in `aiplc_core/migrations` (one history for the whole database); `env.py`
  imports `aiplc_core.modules`, which registers every module's tables.

## 3. The verification loop

The loop's stages are fixed in code; the model works inside a stage but cannot skip one
([ADR-0006](../adr/0006-own-agent-loop-over-provider-sdks.md)).

```mermaid
stateDiagram-v2
    [*] --> Spec: process description
    Spec --> Spec: clarifying questions
    Spec --> Generate: user confirms I/O spec
    Generate --> Compile: ladder model + ST
    Compile --> Generate: compile errors
    Compile --> Verify: compiled program
    Verify --> Generate: failed checks (trace attached)
    Verify --> Done: all checks pass
    Generate --> Failed: round limit reached
    Done --> [*]: program, ladder, trace, report
    Failed --> [*]: best attempt and failing checks
```

1. **Spec.** The model turns the description into a structured I/O spec and asks questions
   until the user confirms it. The confirmed spec is the contract for everything after it.
2. **Generate.** The model emits a ladder model validated against `schemas/ladder.schema.json`;
   our compiler turns it into Structured Text ([ADR-0005](../adr/0005-ladder-model-as-generation-target.md)).
3. **Compile.** STruC++ compiles the ST; errors go back to the model
   ([ADR-0003](../adr/0003-strucpp-and-openplc-runtime.md)).
4. **Verify.** The program runs in the OpenPLC runtime against a plant model for normal
   operation and for each fault case; assertions are evaluated on the trace
   ([ADR-0008](../adr/0008-verification-levels-for-general-processes.md)).
5. **Repair.** On failure, the model receives the failing assertion and the relevant trace
   window. The loop stops after about five rounds.

### Agent tools

| Tool | Purpose |
| --- | --- |
| `get_scenario` | Plant I/O map, expected behaviour and available faults |
| `render_ladder` | Take the model's ladder, validate it, add the confirmed I/O and compile it to ST |
| `compile_program` | Compile ST with STruC++, return diagnostics |
| `run_simulation` | Run the plant for N seconds with operator actions, return a trace |
| `inject_fault` | Stick a sensor, jam an actuator, press the emergency stop mid-cycle |
| `check_assertions` | Evaluate pass/fail rules on a trace |

Exact contracts: [agent-tools.md](../specs/agent-tools.md). The model itself is only offered
`render_ladder`; the server runs the other steps.

### Plants and I/O

The PLC always talks to a plant through Modbus with the same I/O map, whether the plant is the
simulator or the physical rig's I/O board ([ADR-0004](../adr/0004-plants-as-modbus-slaves.md)).
That is what lets one verified program run unchanged on hardware.

## 4. Run lifecycle

A verification run of a saved program (B4, [`runs.v1`](../specs/runs.md),
[`run-events.v1`](../specs/run-events.md)):

```mermaid
sequenceDiagram
    participant W as Web app
    participant A as API
    participant R as Redis
    participant K as Run worker
    participant S as Sandbox pair

    W->>A: POST /v1/runs (program, plant; Idempotency-Key)
    A->>A: verified email, quotas, store run (queued) with its plan
    A->>R: enqueue run (after commit)
    A-->>W: 202 run
    W->>A: WebSocket /v1/runs/{id}/events (replay, then live)
    K->>R: read one message
    K->>K: claim in Postgres (queued to compiling), else acknowledge and drop
    K->>K: compile (compiler container)
    K->>S: start the pair, send the job
    loop every scenario and fault case
        S-->>K: samples, scenario result, trace chunks
        K->>K: re-judge the trace, store events
        K->>R: publish events
        R-->>A: events
        A-->>W: stage, live I/O, results
    end
    K->>K: one transaction: scenarios, assertion results, traces, outcome, provenance
    K->>S: tear down (always)
    K->>R: acknowledge the message
    W->>A: GET /v1/runs/{id}/report
```

From B5 the agent loop drives the same steps for each round:

```mermaid
sequenceDiagram
    participant W as Web app
    participant A as API
    participant R as Redis
    participant K as Worker
    participant S as Sandbox
    participant M as AI provider

    W->>A: POST /runs (confirmed spec)
    A->>A: check quota, store run (queued)
    A->>R: enqueue run
    A-->>W: run id
    W->>A: WebSocket subscribe(run id)
    K->>R: dequeue run
    loop until checks pass or round limit
        K->>M: prompt + tools
        M-->>K: ladder model / tool calls
        K->>S: compile, simulate, inject faults
        S-->>K: diagnostics, trace
        K->>R: publish progress events
        R-->>A: events
        A-->>W: live I/O, stage, results
    end
    K->>A: store result (via DB)
    A-->>W: final report
```

## 5. Security model

| Threat | Control |
| --- | --- |
| Generated code escaping its sandbox | One short-lived sandbox pair per run ([ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md)): the untrusted runtime shares only the driver's network namespace, which has no interface but loopback (no DNS, no egress, host and other runs unreachable); both containers non-root, read-only with small tmpfs, `--cap-drop ALL`, `no-new-privileges`, default seccomp, memory, CPU and PID limits; per-run runtime password and TLS certificate; a hard wall-clock limit; containers labelled by run and removed by the reaper if a worker dies. Only the run worker has the Docker socket |
| Trusting what the sandbox reports | The worker re-judges every trace itself and ends the run `error` (`trace_invalid`) on any disagreement; traces are stored with a SHA-256 checked on every read; finished runs and their results are immutable by database trigger, for every caller |
| Unsafe logic reaching hardware | Deploy only from a verified run; explicit approval by a person on site; audit log of who, what and when |
| Modbus abuse (no authentication) | Modbus bound to the sandbox network or the local plant network only; never exposed publicly |
| Cost abuse by users | Per-user concurrent and daily run quotas, read at check time from the `usage` module (defaults from settings, overrides per user and organisation; [ADR-0018](../adr/0018-platform-administration.md)) and counted atomically; idempotent run creation; run capacity equals the number of run workers. the budget guard reserves spend before each model call |
| Account takeover | Own authentication service to OWASP ASVS 5.0 L2 ([ADR-0013](../adr/0013-own-authentication-service.md), [`auth.v1`](../specs/auth.md)): Argon2id, hashed opaque sessions in an `HttpOnly` `__Host-` cookie, Origin check, no account enumeration, progressive rate limits, optional TOTP, step-up before approve and deploy, audit log |
| Cross-tenant access | Every record scoped to an organisation; checks in the service layer; another tenant's records answer 404 |
| Platform staff misuse or takeover ([ADR-0018](../adr/0018-platform-administration.md)) | Roles granted only from the server's command line; TOTP required and MFA-verified sessions; step-up and a reason for every write; staff see metadata, never customer content; staff cannot act on staff; user and organisation detail views, searches and changes audited; only the `admin` module may call the cross-tenant `platform.py` interfaces |
| Secret leakage | Secrets only in environment variables; never logged; `.env` never committed |

## 6. Deployment views

**Local development** (8 GB laptop): web app runs on the host and rewrites `/api/*` to the API;
Postgres, Redis and Mailpit (local SMTP catcher) run in Docker (`compose.yaml`); the API and
both workers run on the host (`make worker` starts the job worker and the run worker); one run
sandbox pair at a time (about 900 MB with the compiler).

**Hosted beta**: web app on a static or edge host; API, worker, Postgres and Redis on a
container host with Docker so run sandboxes can be started; the number of run workers sets run
concurrency, and only they get the Docker socket. Hosting is a milestone of its own (phase B12, [backend roadmap](../roadmaps/backend-roadmap.md)).

**On site (reference rig)**: a laptop runs the OpenPLC runtime as a soft PLC; an Arduino Mega
running Modbus RTU firmware acts as its I/O board; the rig runs on 12 V DC with a hardwired
emergency stop ([ADR-0011](../adr/0011-hardwired-emergency-stop-on-reference-rig.md)).
