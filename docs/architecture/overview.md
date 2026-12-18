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
        worker[Worker<br/>verification runs]
        db[(PostgreSQL)]
        redis[(Redis<br/>queue, events, limits)]
    end

    subgraph Sandbox["Run sandbox (one per run, no network)"]
        strucpp[STruC++<br/>ST to C++]
        runtime[OpenPLC runtime<br/>scan cycle]
        sim[Plant simulator]
    end

    llm[(AI provider)]
    smtp[(SMTP server<br/>Mailpit in development)]

    web <-->|HTTPS REST + WebSocket,<br/>same origin via /api rewrite| api
    api --> db
    api <-->|enqueue runs,<br/>subscribe to events| redis
    worker <-->|dequeue runs,<br/>publish events| redis
    worker --> db
    worker -->|account email| smtp
    worker <-->|tool calls| llm
    worker -->|compile, run, inject faults| Sandbox
    sim <-->|Modbus TCP| runtime
```

| Container | Responsibility | Code |
| --- | --- | --- |
| Web app | Prompt, spec review, ST editor, ladder view, live plant view, approvals | `apps/web` |
| API | Own authentication service (sessions, verification, reset, MFA; [ADR-0013](../adr/0013-own-authentication-service.md)), organisations, projects, runs; REST and WebSocket; enqueues jobs; never executes generated code | `apps/api` |
| Worker | Executes queued jobs ([ADR-0015](../adr/0015-taskiq-redis-streams-queue.md)): account email (B3), runs (B4: agent loop, toolchain, sandbox, progress events) | `apps/worker` |
| PostgreSQL | Users, sessions, organisations, memberships, audit events, projects, specs, programs, runs, run logs, benchmark results ([ADR-0014](../adr/0014-sqlalchemy-and-alembic.md)) | |
| Redis | Job queue (Redis Streams), live event fan-out, rate limits (sign-in, compile) and spend limits ([ADR-0007](../adr/0007-redis-job-queue-and-separate-worker.md)) | |
| Run sandbox | Isolated container per run: compiler, runtime and plant model ([ADR-0010](../adr/0010-product-grade-baseline.md)) | `packages/plc`, `packages/simulator` |

Shared Python packages: `core` (models, config, logging), `agent` (provider adapters, tools,
loop), `ladder` (ladder model and compiler), `simulator` (engine, components, Modbus link),
`plc` (STruC++ and OpenPLC adapters).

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
| `compile_program` | Compile ST with STruC++, return diagnostics |
| `run_simulation` | Run the plant for N seconds with operator actions, return a trace |
| `inject_fault` | Stick a sensor, jam an actuator, press the emergency stop mid-cycle |
| `check_assertions` | Evaluate pass/fail rules on a trace |
| `render_ladder` | Validate a ladder model against the schema |

Exact contracts are specified in `docs/specs/agent-tools.md` (planned).

### Plants and I/O

The PLC always talks to a plant through Modbus with the same I/O map, whether the plant is the
simulator or the physical rig's I/O board ([ADR-0004](../adr/0004-plants-as-modbus-slaves.md)).
That is what lets one verified program run unchanged on hardware.

## 4. Run lifecycle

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
| Generated code escaping its sandbox | One short-lived container per run; no network; CPU, memory and time limits; non-root; read-only filesystem except a scratch directory |
| Unsafe logic reaching hardware | Deploy only from a verified run; explicit approval by a person on site; audit log of who, what and when |
| Modbus abuse (no authentication) | Modbus bound to the sandbox network or the local plant network only; never exposed publicly |
| Cost abuse by users | Per-user run and AI spend limits enforced in Redis; global monthly budget cap |
| Account takeover | Own authentication service to OWASP ASVS 5.0 L2 ([ADR-0013](../adr/0013-own-authentication-service.md), [`auth.v1`](../specs/auth.md)): Argon2id, hashed opaque sessions in an `HttpOnly` `__Host-` cookie, Origin check, no account enumeration, progressive rate limits, optional TOTP, step-up before approve and deploy, audit log |
| Cross-tenant access | Every record scoped to an organisation; checks in the service layer; another tenant's records answer 404 |
| Secret leakage | Secrets only in environment variables; never logged; `.env` never committed |

## 6. Deployment views

**Local development** (8 GB laptop): web app runs on the host and rewrites `/api/*` to the API;
Postgres, Redis and Mailpit (local SMTP catcher) run in Docker (`compose.yaml`); the API and
worker run on the host; one run sandbox at a time.

**Hosted beta**: web app on a static or edge host; API, worker, Postgres and Redis on a
container host with Docker so run sandboxes can be started; worker count sets run
concurrency. Hosting is a milestone of its own (phase B12, [backend roadmap](../roadmaps/backend-roadmap.md)).

**On site (reference rig)**: a laptop runs the OpenPLC runtime as a soft PLC; an Arduino Mega
running Modbus RTU firmware acts as its I/O board; the rig runs on 12 V DC with a hardwired
emergency stop ([ADR-0011](../adr/0011-hardwired-emergency-stop-on-reference-rig.md)).
