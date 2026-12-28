# Backend Implementation Roadmap — Zoralogic

**Version:** 1.0 · **Created:** 2026-12-17 · **Status:** Approved (2026-12-17)
**Companion documents:** [`roadmap-index.md`](./roadmap-index.md) · [`frontend-roadmap.md`](./frontend-roadmap.md) · [`../architecture/overview.md`](../architecture/overview.md) · [`../adr/`](../adr/README.md)

---

## How to Use This Roadmap

This is the backend execution tracker. Every phase has a permanent ID (`B0`–`B13`) referenced by
the frontend roadmap, the index, ADRs and pull requests. Work the phases in the order the index
sets (`Bn` then `Fn`), one phase per work session.

### Rules

1. **A phase is complete only when its Definition of Done is fully met.** Compiling is not done.
2. **Gating decisions come first.** Each phase lists the ADRs that govern it. A `Proposed` or
   unwritten ADR blocks the phase until it is decided.
3. **Specs before code.** Where a phase defines a schema or contract, it is written and reviewed
   before the code that depends on it.
4. **Testing is part of every phase.** The listed test levels are the minimum.
5. **Backend-complete means frontend-consumable** (index §8): the paired frontend phase can build
   against real endpoints and seed data with no hand-made fixtures.
6. **Use the FastAPI skill** (`fastapi`, installed with `library-skills`) for all backend work:
   load it before writing code (mandatory, `AGENTS.md` Part 3). Follow `AGENTS.md` for Git rules.
7. **Scope does not grow silently.** Anything useful outside the phase goes under its Deferred
   items as **Candidate / Deferred**.

### Phase template

Each phase has: status line (gating ADRs, frontend pair, target window) · Objective · Scope ·
References · Dependencies · Modules and services · API work (named contract and endpoint table) ·
Database work · Background jobs and workers · Security and authorization work ·
Verification-integrity considerations · Testing requirements · Frontend dependencies ·
Integration dependencies · Definition of Done · Exit criteria · Deferred items. **Implementation
notes** are added when the phase closes.

### Conventions used in every phase

- API routes are versioned under `/v1`; errors use the canonical envelope from B0
  (`docs/specs/api-conventions.md`).
- Every user-owned record carries `organization_id` (from B3) and is checked in the service layer.
- Business logic lives in services in `packages/*`; routers in `apps/api` stay thin.
- Long work runs in the worker (from B4), never in a request.
- Generated code is untrusted and only ever runs inside a run sandbox.

---

## Phase Map

| ID  | Phase                                     | Gating ADRs                    | Frontend pair | Status      |
| --- | ----------------------------------------- | ------------------------------ | ------------- | ----------- |
| B0  | Engineering Foundation & API Conventions  | 0001, 0002                     | F0            | COMPLETE    |
| B1  | PLC Toolchain & Runtime Adapter           | 0003, 0004                     | F1            | COMPLETE    |
| B2  | Simulation Engine & Reference Plants      | 0004                           | F2            | COMPLETE    |
| B3  | Accounts, Organisations & Projects        | 0010, 0013, 0014, 0015         | F3            | COMPLETE    |
| B4  | Run Orchestration & Sandbox               | 0007, 0010, 0015, 0016, 0017, 0018 | F4        | COMPLETE    |
| B5  | AI Agent: I/O Spec & Verify-and-Fix Loop   | 0006, 0008, 0012, 0018         | F5            | PARTIAL     |
| B6  | Ladder Model & Compiler                   | 0005                           | F6            | PARTIAL     |
| B7  | Wastewater Plant & Benchmark v0           | 0008, 0012                     | F7            | PARTIAL     |
| B8  | Export & Interoperability                 | —                              | F8            | PARTIAL     |
| B9  | Hardware Targets & Deployment             | 0004, 0009, 0011, 0020, 0021   | F9            | PARTIAL     |
| B10 | Composed Plants (verification level 2)    | 0008                           | F10           | COMPLETE    |
| B11 | Evaluation & Benchmark v1                 | 0012                           | F11           | PARTIAL |
| B12 | Beta Hardening & Operations               | 0010, 0018                     | F12           | PARTIAL     |
| B13 | Platform Administration (worked before B12) | 0013, 0017, 0018             | F13           | COMPLETE    |

---

# B0 — Engineering Foundation & API Conventions

**Status:** COMPLETE (PR #1 merged; laptop check confirmed 17 Dec) · **Gating ADRs:** 0001, 0002 · **Frontend pair:** F0 · **Target window:** 17–23 Dec

## Objective

Establish the monorepo, tooling, CI, repository rules and documentation, and fix the API
conventions every later endpoint follows, so no later phase invents its own.

## Scope

- uv workspace: `apps/api`, `apps/worker`, `packages/core`, `agent`, `ladder`, `simulator`, `plc`.
- Typed settings (`AIPLC_*`), structured logging, `GET /health`.
- Ruff, strict Pyright, pytest; CI for Python and web; Dependabot; Git hooks and repository-rules
  CI job.
- `compose.yaml` with Postgres and Redis for local development.
- Documentation set: product, architecture, ADRs, roadmaps, development guide.
- **API conventions** (remaining): `docs/specs/api-conventions.md` and its implementation:
  `/v1` prefix, canonical error envelope `{error: {code, message, retryable, request_id, details}}`,
  `X-Request-ID` middleware (generated if absent, echoed, bound to logs), `Idempotency-Key`
  header semantics (implemented in B4), pagination shape (`items`, `next_cursor`).

## References

[ADR-0001](../adr/0001-record-architecture-decisions.md) · [ADR-0002](../adr/0002-monorepo-with-uv-and-pnpm.md) ·
[Development guide](../guides/development.md) · `fastapi` skill

## Dependencies

**Depends on:** nothing. **Depended on by:** every phase; F0.

## Modules and services

`aiplc_core.config`, `aiplc_core.logging`; new `aiplc_core.errors` (error types and codes),
`aiplc_api.middleware` (request id, exception handlers).

## API work

**Contract: `api-conventions` (documented, not versioned) — consumed by F0.**

| Endpoint      | Purpose                                     |
| ------------- | ------------------------------------------- |
| `GET /health` | Liveness and version (done)                 |

Exception handlers map validation errors (422), not-found (404), domain errors and unhandled
errors (500, no internals leaked) to the envelope.

## Database work

None (Postgres runs in Compose; schema starts in B3).

## Background jobs and workers

Worker entry point only (queue arrives in B4).

## Security and authorization work

No secrets in the repo (GitGuardian finding resolved by moving the local password to `.env`);
request body limit (1 MB); production hides interactive docs; error responses never leak stack
traces.

## Verification-integrity considerations

None yet. The conventions fixed here (request id in every log line and response) are what later
phases use to trace a run end to end.

## Testing requirements

| Level       | Requirement                                                                      |
| ----------- | -------------------------------------------------------------------------------- |
| Unit        | Settings validation; error envelope serialisation for each exception type        |
| Integration | `/health`; request id generated and echoed; 413 on oversized body; 422 envelope  |
| Contract    | OpenAPI document generates and is committed for F0's type generation             |

## Frontend dependencies

**F0 consumes:** the OpenAPI document, the error envelope, and `X-Request-ID`.

## Integration dependencies

None inbound.

## Definition of Done

1. [x] `make setup && make check` passes from a clean clone.
2. [x] CI runs lint, types, tests and build for Python and web on every PR.
3. [x] Git hooks and the repository-rules job enforce `AGENTS.md` Part 1.
4. [x] `/health` returns status and version; oversized bodies get 413.
5. [x] Documentation set published (product, architecture, ADRs, roadmaps, guide, glossary).
6. [x] `docs/specs/api-conventions.md` written; error envelope and request-id middleware
       implemented and tested; OpenAPI document exported to `apps/api/openapi.json` with a CI drift
       check.
7. [x] `docker compose up -d --wait` verified on the development laptop (Docker Hub is blocked in
       cloud sessions).

## Exit criteria

- PR #1 merged with all CI checks green (the PR-text rule needs the environment's footer removed;
  GitGuardian finding marked as a test credential).
- F0 confirms the OpenAPI document and envelope are enough to build the typed client.

## Deferred items

- Observability beyond structured logs (B12).

## Implementation notes (2026-12-17)

- **Error envelope everywhere.** `aiplc_core.errors` defines framework-free `AppError` subclasses
  and the code catalogue; `aiplc_api.errors` installs handlers for domain errors, validation errors
  (never echoing submitted values), framework HTTP errors and unhandled exceptions (logged with the
  request id, body hides internals). The OpenAPI document declares `ErrorResponse` as every
  operation's default and 422 response, so generated clients know the shape.
- **The 413 needed two fixes.** FastAPI's app-level `max_body_size` runs *outside* user
  middleware and Starlette's limiter writes a hard-coded plain-text 413 that no exception handler
  sees. The limit therefore sits on one top-level `APIRouter` (`main.build_api_router`, which every
  router must be included through), and `ErrorNormalizationMiddleware` rewrites any non-JSON error
  response into the envelope. A test sends an oversized body to a real route to guard the router
  rule.
- **Request id on unhandled errors.** Starlette sends 500 responses from its outermost layer, after
  our middleware has reset its context variable, so the id is also stored on the request scope and
  error responses set `X-Request-ID` themselves. A test checks the 500 body carries the client's id.
- **OpenAPI export.** `uv run python -m aiplc_api.export_openapi` (or `make openapi`) writes
  `apps/api/openapi.json`; CI and `make check` run it with `--check` and fail on drift.
- Tests: 30 Python tests (error paths, request ids, catalogue, exporter); Ruff, strict Pyright and
  Prettier clean.
- **Phase closed (2026-12-17).** Haneef confirmed `docker compose up -d --wait` on the development
  laptop (DoD 7), the last open item; it had already passed in the B1 cloud session. B0 is
  COMPLETE. F0 and B1, which started before this check, recorded that as a deviation; F1 needs none.

---

# B1 — PLC Toolchain & Runtime Adapter

**Status:** COMPLETE (17 Dec on `feature/b1-plc-toolchain`) · **Gating ADRs:** 0003 (validated here), 0004 (accepted here) · **Frontend pair:** F1 · **Target window:** 22 Dec – 2 Jan

## Objective

Prove that our own code can compile Structured Text with STruC++ and run it on OpenPLC Runtime v4
with a real scan cycle, and wrap both behind stable adapters, so every later phase compiles and
executes real PLC code through one interface.

## Scope

- **Compiler adapter:** pinned STruC++ build in a container image (`infra/images/strucpp/`);
  `CompilerService` compiles ST to C++ sources and returns structured diagnostics
  `{line, column, severity, code, message}`; wrapper for STruC++'s ST unit-test runner (used by
  level-1 checks in B5).
- **Runtime adapter:** pinned Runtime v4 image (digest); `RuntimeAdapter` interface with an
  `OpenPlcV4Adapter` implementation: package STruC++ output into the program ZIP the runtime
  accepts, authenticate (JWT), upload, poll build status, start, stop, read status.
- **Spike, recorded as evidence:** can the runtime poll an external Modbus TCP slave, and with
  which address mapping? Settle ADR-0004 (accept, or supersede with the runtime's own Modbus server
  plus a documented mapping).
- **Test plant:** minimal Modbus TCP slave (pymodbus) modelling a motor with run feedback; the
  seed of B2's Modbus link.
- **Fallback:** if the v4 upload path cannot be automated reliably, implement `OpenPlcV3Adapter`
  behind the same interface and write a superseding ADR.
- **Licence review** of STruC++ and the runtime for a hosted product, recorded in
  `docs/architecture/third-party.md` (new register of third-party components and licences).
- Compose profile `plc` to run the runtime locally.
- **`toolchain.v1`**: a stateless compile endpoint for editor feedback.

## References

[ADR-0003](../adr/0003-strucpp-and-openplc-runtime.md) · [ADR-0004](../adr/0004-plants-as-modbus-slaves.md) ·
[Architecture §3](../architecture/overview.md) · OpenPLC Runtime v4 and STruC++ upstream docs

## Dependencies

**Depends on:** B0. **Depended on by:** B2, B4 and every phase that compiles or runs code; F1.

## Modules and services

`packages/plc`: `CompilerService`, `DiagnosticsParser`, `ProgramPackager`, `RuntimeAdapter`
(protocol), `OpenPlcV4Adapter`, `RuntimeError` types. `packages/simulator`: `ModbusSlaveServer`
(test plant only).

## API work

**Contract published as `toolchain.v1` — consumed by F1.**

| Endpoint                       | Purpose                                                                 |
| ------------------------------ | ----------------------------------------------------------------------- |
| `POST /v1/toolchain/compile`   | Compile ST (≤ 64 KB) and return diagnostics, compiler version, duration |
| `GET /v1/toolchain/info`       | Pinned compiler and runtime versions                                    |

Unauthenticated in B1 (local only) and rate-limited by IP; requires authentication from B3.

## Database work

None.

## Background jobs and workers

None. Compile is synchronous with a 10 s timeout; in B4 run-time compilation moves into the worker,
while this endpoint stays synchronous for the editor.

## Security and authorization work

- Compilation runs in a throwaway container: no network, CPU and memory limits, read-only root
  filesystem with a tmpfs scratch directory, 10 s wall-clock limit, non-root user.
- Source is passed as a file, never interpolated into a shell command.
- Runtime admin credentials come from the environment; the runtime's REST and Modbus ports are on
  an internal Docker network only.
- Input size limit and IP rate limit on the compile endpoint.

## Verification-integrity considerations

- Diagnostics are never swallowed or rewritten; the raw compiler message is kept.
- Every compile result records the compiler version; every runtime interaction records the
  runtime image digest. These become part of run provenance in B4.

## Testing requirements

| Level       | Requirement                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Unit        | Diagnostics parser against captured real STruC++ outputs; packager produces the expected ZIP layout                          |
| Integration | (`-m integration`, Docker) compile valid and invalid ST; upload a hand-written start-stop program, start it, drive `START_PB` via the test plant and observe `MOTOR` within N scans; E-stop drops the output |
| Contract    | `toolchain.v1` in the OpenAPI document                                                                                       |
| Security    | Compile container cannot resolve DNS or open sockets; oversized source → 413; slow compile → timeout error in the envelope    |

## Frontend dependencies

**F1 consumes** `toolchain.v1`'s diagnostic shape to place markers in the editor.

## Integration dependencies

Docker available locally and in CI; registry access to pull the pinned images (cloud sessions need
`registry-1.docker.io` allowed, or the spike runs on the laptop).

## Definition of Done

1. [x] STruC++ and Runtime v4 pinned by version and image digest; `docker compose --profile plc up` runs the runtime.
2. [x] Valid and invalid ST compile through `CompilerService` with structured diagnostics (line, column, message).
3. [x] From Python code alone (no OpenPLC Editor), a start-stop program is compiled, packaged, uploaded, started and observed driving outputs.
4. [x] The Modbus slave-polling question is answered with evidence; ADR-0004 is accepted or superseded.
5. [x] ADR-0003's validation is recorded: confirmed, or superseded by the v3 fallback ADR.
6. [x] Licence review recorded in `docs/architecture/third-party.md`.
7. [x] `toolchain.v1` published, sandboxed, size-limited and rate-limited.
8. [x] Integration suite runs in a CI job with Docker and passes.

## Exit criteria

- F1 can build against `toolchain.v1`.
- No open question remains about how a program reaches the runtime.

## Deferred items

- Raspberry Pi runtime target (ADR-0009, later).
- Faster-than-real-time execution (stretch, revisit after B4 measurements).

## Implementation notes (2026-12-17)

- **Order deviation.** B1 started while B0 was still IN PROGRESS. B0's only open item was the
  laptop `docker compose up` check. The developer chose to go ahead and record it here. As
  supporting evidence, `docker compose up -d --wait` brought Postgres and Redis up healthy in
  this cloud session. The laptop check itself is still open under B0.
- **Spike first.** [`docs/spikes/b1-openplc-v4.md`](../spikes/b1-openplc-v4.md) holds the
  evidence: pins, the upload ZIP contract (taken from OpenPLC Editor's
  `compose-runtime-v4-bundle.ts`), the REST calls, the Modbus mapping and timings. Results:
  build in 2.0 s, `START_PB` → `MOTOR` in 0.06 s, E-stop drop in 0.12 s. ADR-0003 is validated,
  so the v3 fallback was not built. ADR-0004 is accepted with the address table.
- **Compiler driver uses STruC++'s library API, not CLI text.** The editor drives STruC++
  through `compile()`, which returns structured diagnostics and the full artefact set.
  `infra/images/strucpp/driver.mjs` wraps it (`check`, `bundle`, `test` and `version` modes,
  JSON on stdin and stdout). `DiagnosticsParser` still parses gcc-style text for the test
  runner and as a fallback. Fixtures are real outputs captured from the pinned image.
  End-of-file errors have no location (`line: null`), as the spec says.
- **Sandbox.** One `docker run` per compile: `--network none`, read-only root, a 16 MB `noexec`
  tmpfs, 1 CPU, 256 MB with no swap, 64 pids, `--cap-drop ALL`, `no-new-privileges` and uid
  10001. The container is killed by name on timeout. The source goes in on **stdin** rather
  than as a file: same effect, no bind mount. ST unit tests get 768 MB and an executable 96 MB
  tmpfs because g++ builds a binary. Integration tests prove there is no DNS, no outbound
  socket, a read-only root, the 504 timeout, and that no container is left behind.
- **Runtime adapter.** `OpenPlcV4Adapter` (httpx2, async) bootstraps the admin account from
  `AIPLC_PLC_RUNTIME_USERNAME`/`_PASSWORD` on a fresh runtime, logs in, logs in again once on
  401, renews every 12 min, uploads, polls the build, starts, stops, reads status and logs.
  Replies are parsed with Pydantic models. Every `BuildResult` records the runtime version and
  image for B4's provenance. TLS is verified against a local dev certificate
  (`scripts/plc-dev-certs.sh`). Verification can only be turned off explicitly, and never in
  production.
- **Deviation: runtime REST on loopback, not an internal network.** In B1 the test plant runs
  in the test process on the host, so the runtime must reach the host
  (`host.docker.internal`) and the tests must reach the runtime. Its REST port is published
  on `127.0.0.1` only. A per-run internal network, with runtime and plant side by side, is
  B4's run sandbox (ADR-0016).
- **Deviation: own Modbus TCP slave instead of pymodbus.** pymodbus 3.16 deprecates its
  server datastore ahead of v4, and its addressing changed under us. `aiplc_simulator.modbus_slave`
  is a small async slave (FC 1–6, 15, 16) that B2 builds on. pymodbus is now a dev-only
  dependency that checks our slave as an independent client.
- **`toolchain.v1`.** Spec in [`docs/specs/toolchain.md`](../specs/toolchain.md). Compile
  errors are a 200 result. The envelope covers 413, 422, 429 with `Retry-After`, 503 and the new
  `timeout` code (504, retryable). The rate limit is an in-process sliding window per client IP
  (30 per 60 s). It is per process and resets on restart, which is acceptable while B1 is
  local-only (see Candidate / Deferred). OpenAPI and `@aiplc/ts-contracts` were regenerated.
- **B0 bug fixed on the way.** `.env.example` set `AIPLC_API_CORS_ORIGINS` to a bare URL, which
  pydantic-settings cannot parse as a list, so a fresh `.env` broke the API. It is now a JSON
  list, and a test loads `.env.example` through `Settings`. Blank secrets in `.env` now mean
  "unset".
- **Environment findings.** `SYS_RESOURCE` (from upstream's example) is refused by some
  kernels, so the runtime runs with `SYS_NICE` only. Under cgroup v1 `SCHED_FIFO` is still
  denied: one scan overrun in 659. Verification must judge timing in scans and margins. B4
  measures this.
- **Tests.** Unit: 143 Python tests (core 13, plc 69, simulator 19, apps 42). Integration
  (`make integration`): 7 tests. They cover the real compiler image (valid and invalid ST,
  bundle, ST unit tests, sandbox denial, timeout) and the end-to-end motor run on Runtime
  v4.4.1: start latches, E-stop drops it and it stays off, and missing run feedback trips
  `FAULT` after the 2 s timer. The CI `integration` job runs those steps
  (`make compiler-image`, `make plc-up`, `make integration`). They passed here from an empty
  runtime volume. The job's first GitHub run is on this phase's pull request.
  `make check` is green.

### Candidate / Deferred

- Redis-backed compile rate limiter shared across API processes (B3 with auth, or B12).
- A warm compiler pool or long-lived compile worker if the ~1.8 s per compile is too slow for
  editor feedback (measure in F1/B4).
- Register mappings (FC 4/16 → `%IW`/`%QW`) are supported by the runtime but first exercised
  in B2.
- Runtime licence choice for B9 deployments (GPLv3 source offer or commercial licence); see
  `docs/architecture/third-party.md`.

### Post-completion gap closure (2026-12-17, found in F1)

- `Retry-After` on the compile 429 was not readable from the browser: it is not a CORS-safelisted
  header and the API exposed only `X-Request-ID`. The CORS middleware now exposes `Retry-After`
  too (`aiplc_api.main`), with a test in `test_request_id.py`. No contract change: the spec
  already promised the header.

---

# B2 — Simulation Engine & Reference Plants

**Status:** COMPLETE (17 Dec on `feature/b2-simulation-engine`) · **Gating ADRs:** 0004 · **Frontend pair:** F2 · **Target window:** 5–15 Jan

## Objective

Build the plant simulator that plays the factory over Modbus, with scripted operator actions,
fault injection, recorded traces and assertions, and validate it with two reference plants whose
golden programs pass and known-bad programs fail.

## Scope

- **Specs first:** `docs/specs/plant-format.md` + `schemas/plant.schema.json` (v1): I/O map
  (tag, type, direction, address, description), components and parameters, initial state,
  scenarios (operator actions at times), faults, assertions; `docs/specs/trace-format.md` +
  `schemas/trace.schema.json`; `docs/specs/safety-rules.md`.
- **Engine:** fixed time step (50 ms default) scheduler; Modbus TCP slave link (per ADR-0004);
  component library v1: motor with run feedback, tank with level and level switches, pump, valve,
  analog level sensor; scaled timer presets so scenarios last 30–90 s.
- **Scenarios and faults:** operator actions (press/release, selector), fault injection (stuck
  sensor, jammed actuator, E-stop mid-cycle, sensor failure).
- **Traces:** recorder producing `trace.v1` (signal metadata, samples, scan count, provenance).
- **Assertions:** a small temporal rule language evaluated on traces, e.g.
  `never(P1_FEED and T2_HIGH)`, `after(ESTOP, within: 1 scan) all_outputs_off`,
  `eventually(MOTOR, within: 2 s) after START_PB`; results carry the failing time window.
- **Fixed safety rules** (from `safety-rules.md`), applied to every plant automatically and not
  editable through any API: E-stop drops all actuators within one scan of the PLC seeing it
  (checked against the E-stop budget, `safety-rules.md` §3); declared interlocked output
  pairs never on together; all actuators off at start-up (indicators exempt).
- **Scenario runner:** orchestrates runtime (B1 adapter) + plant + script, returns a trace.
- **Reference plants:** `plants/motor-start-stop/`, `plants/tank-fill-drain/`, each with
  `plant.yaml`, golden program, known-bad programs (each naming the assertion it must fail), and
  committed reference traces regenerated and diff-checked in CI.
- CLI: `uv run aiplc-sim run --plant tank-fill-drain --program golden.st --scenario normal`.

## References

[ADR-0004](../adr/0004-plants-as-modbus-slaves.md) · [ADR-0008](../adr/0008-verification-levels-for-general-processes.md) (level 3) ·
[Architecture §3](../architecture/overview.md) · [Glossary](../glossary.md)

## Dependencies

**Depends on:** B1. **Depended on by:** B4, B5, B7, B10; F2.

## Modules and services

`packages/simulator`: `PlantRegistry`, `PlantLoader` (schema validation), `SimulationEngine`,
`components/*`, `ModbusLink`, `ScenarioRunner`, `FaultInjector`, `TraceRecorder`,
`AssertionEvaluator`, `SafetyRules`.

## API work

**Contracts published as `plants.v1` and `trace.v1` — consumed by F2.**

| Endpoint                                              | Purpose                                                         |
| ----------------------------------------------------- | --------------------------------------------------------------- |
| `GET /v1/plants`                                      | Catalogue: id, name, description, I/O count, scenarios          |
| `GET /v1/plants/{plant_id}`                           | Full definition: I/O map, components, scenarios, faults, assertions, safety rules applied |
| `GET /v1/plants/{plant_id}/reference-trace?scenario=` | Golden-program trace for that scenario (`trace.v1`)             |

## Database work

None. Reference plants are versioned files; each definition carries a content hash used as its
version in provenance.

## Background jobs and workers

None (runs arrive in B4). Reference traces are produced by the CLI and checked in CI.

## Security and authorization work

Reference plant definitions are trusted (in the repo); untrusted definitions arrive in B10 and
need their own validation. Scenario length and sample count are bounded.

## Verification-integrity considerations

- **Determinism:** the same program, plant, scenario and seed give identical assertion results;
  sample timing may jitter within a documented tolerance, which assertions respect.
- Golden programs must pass every assertion, including safety rules; each known-bad program must
  fail with the assertion it names.
- Assertions run on the recorded trace, never on live values, so the report can be reproduced.
- Every trace records plant version hash, program hash, compiler and runtime versions and seed.

## Testing requirements

| Level       | Requirement                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| Unit        | Each component's behaviour; assertion evaluator truth tables and time windows; schema positive and negative examples |
| Integration | Golden and known-bad suites against the real runtime; every fault case; determinism (run twice, compare) |
| Contract    | `plants.v1`, `trace.v1` schemas and OpenAPI                                                          |
| CI          | Reference traces regenerated and diffed against committed copies                                     |

## Frontend dependencies

**F2 consumes** `plants.v1` (to draw plants and I/O maps) and `trace.v1` (to play traces).

## Integration dependencies

B1's adapter and test plant.

## Definition of Done

1. [x] `plant-format.md`, `trace-format.md`, `safety-rules.md` and both schemas written and reviewed.
2. [x] Engine, component library v1, scenarios, fault injection and trace recorder implemented.
3. [x] Assertion language implemented with failing-window reporting.
4. [x] Safety rules applied to every plant and impossible to disable through any API.
5. [x] Motor and tank reference plants: golden passes everything; every known-bad fails with its named assertion.
6. [x] Determinism test passes; reference traces regenerate identically in CI.
7. [x] `plants.v1` and `trace.v1` endpoints published with seed data (the two plants).

## Exit criteria

- F2 can render plants and play traces from real endpoints.
- B4 can call `ScenarioRunner` as a library.

## Deferred items

- Wastewater plant (B7). Composed plants (B10). Faster-than-real-time mode.

## Implementation notes (2026-12-17)

- **Decisions taken with the developer (17 Dec), recorded in the specs.**
  - *E-stop bound is a computed budget.* "Within one scan of the PLC seeing the input" cannot be
    observed from the plant side, so `SR-ESTOP` checks the plant-side trace against
    B = ceil((scan + 2 × poll) / step) × step + step: 150 ms with today's 20 ms scan, 20 ms poll
    and 50 ms step (`safety-rules.md` §3). This deviates from the literal wording of the
    roadmap index §5 and of this phase's scope ("within one scan", corrected in both to point at
    the budget) and from the scope example `within: 1 scan`: durations in the language are in
    milliseconds and seconds only.
  - *Safety rules cover actuators only.* Each output declares `class: actuator` (default) or
    `indicator`; the E-stop and start-up rules apply to actuators, so a fault or E-stop lamp may
    light. Interlocks apply to the declared pairs. The rules are built in code
    (`aiplc_simulator.safety`) from the plant's E-stop roles and interlocks and appended to every
    evaluation; ids starting `SR-` are reserved, and no schema field, CLI flag or endpoint can
    remove or edit them. The API reports them with `fixed: true`.
  - *Tolerant trace equivalence* (`trace-format.md` §5): the same digital transitions in order,
    each within ±2 steps; analog values within ±2 steps and a band of 1 % of the reference span
    (minimum 1); identical assertion results. The determinism test and the reference check use
    the same comparator (`compare.py`).
- **Assertion language.** `always`, `never`, `eventually(P, within: D) after Q`,
  `after(Q, within: D) P`, plus an `until R` clause on `after` (added during B2 so "nothing
  restarts after an E-stop until START" is expressible). Rising-edge triggers, failing windows
  `[start, end)`, parsed when the plant loads. `stable(P, for: D)` from the plan was not needed
  by either plant and was not built.
- **Results on the real compiler and OpenPLC Runtime v4.4.1.** Both golden programs pass every
  assertion and safety rule in all 7 scenarios; all 10 known-bad programs fail with the
  assertion they name (motor: A2, SR-ESTOP, A4, A5, SR-STARTUP; tank: A2, SR-INTERLOCK-1, A1,
  A7, A4). PLC reactions show up one step (≤ 50 ms) after the input that caused them; every
  committed run had 0 late steps; a 20 s motor scenario makes about 2,000 Modbus requests and a
  33 s tank scenario about 6,600. The tank's analog transmitter (FC4) and HMI register (FC16) are
  the first use of the register mappings; both work.
- **Tuning found by the suites.** The first tank parameters (10 L/s inlet, high switch at 85 %)
  let the overfill known-bad reach the 92 % backstop within A2's 1 s, so it passed. The inlet
  is now 6 L/s and the high switch 80 %, about 2 s apart. Python ports of every reference program
  (`tests/test_reference_logic.py`, run with the stand-in PLC `testing.run_soft`) now check each
  assertion separates golden from known-bad in milliseconds before a real-time run.
- **CI.** The integration job runs the suites through pytest
  (`tests/integration/test_reference_plants.py`), which calls the same `run_golden` and
  `run_known_bad` as `aiplc-sim check-reference` and `check-known-bad`, rather than a separate CLI
  step. `make integration` took 8 min here (13 tests); the job timeout is raised from 30 to
  45 min. The B1 tests are unchanged.
- **Deviations from the plan and the roadmap text.**
  - Scenarios last 12–33 s, not the 30–90 s in this phase's scope, to keep the real-time CI job
    short; they still cover every fault and the restart cases.
  - `motor_plant.py` (B1's hand-written test plant) is kept unchanged for B1's integration test
    rather than folded into the motor component.
  - The module names in "Modules and services" map to modules rather than classes: fault
    injection lives in `engine.py`, recording in `engine.py` and `evaluation.py`, the Modbus link
    in `link.py` plus B1's `modbus_slave.py`, and the loader in `loader.py`.
  - `trace.v1` records `scan_count: null`: Runtime v4 exposes no scan counter, so traces carry
    the declared scan and poll cycles and the Modbus request count instead (`trace-format.md`).
  - The plant JSON Schema is read from the repository (`schemas/plant.schema.json`) and the
    registry defaults to `plants/` in the repository (`AIPLC_PLANTS_DIR` overrides it). A
    packaged deployment must ship both; to revisit when the API gets a container image.
- **`plants.v1`** ([`docs/specs/plants.md`](../specs/plants.md)): catalogue, full definition
  (with the derived Modbus table and IEC location for each point) and the safety rules applied
  per scenario, ETag set to the version hash with `If-None-Match` support, and the committed
  reference traces. Plants load at API start-up; a broken plant stops start-up.
- **Candidate / Deferred.**
  - **Candidate: faster-than-real-time simulation with real timer presets** (decided in F2, 17
    Dec). B2 traces are in wall-clock time with presets shortened so scenarios last 12–33 s. A
    display scale ("minutes of plant time") was rejected: it would only relabel the seconds and
    contradict the presets in the code. Once the simulator runs real presets faster than real
    time, the trace axis can honestly show plant time. Revisit after B4's measurements.
  - Selector actions use `set` on an operator input; no dedicated selector component yet.

## Post-completion gap closure (2026-12-17, from F2)

- **What a faulted signal should have read.** F2's trace viewer draws a dashed "should have read"
  line on a faulted signal, and that must come from the simulator, not from the viewer guessing
  the plant's bindings. Added in F2's branch (`feature/f2-plant-trace-viewer`) at the
  developer's request, under the "right result comes first" rule (AGENTS.md Part 4):
  - `trace-format.md` §7 and `schemas/trace.schema.json`: optional `signals[].actual_signal`,
    set only for a `stuck_sensor` fault on an input bound to a component port whose state equals
    the tag sample for sample (today only `level_switch` `output` → `<id>.active`). Absent for
    E-stop, jammed actuators, motor and pump feedback (it lags `running`) and analog sensors (raw
    register vs engineering units). Additive: older traces stay valid `trace.v1`.
  - Engine table `EXACT_PORT_STATES`; the comparator treats `actual_signal` as part of the signal
    list. Tests: engine cases for every fault type, the comparator, schema examples, and a mapping
    proof over the committed traces (in every scenario without faults, each tag equals its state
    at every sample).
  - Simulator 0.3.0. All seven reference traces regenerated with `aiplc-sim regen-reference` on
    strucpp 1.0.0 and OpenPLC Runtime v4.4.1 in a cloud session (Docker started there; compiler
    image built with `EXTRA_CA`); `make integration` passed (13 tests, 8 min). Only
    `tank-fill-drain/stuck-high-switch` names an `actual_signal` (`LS_HIGH` → `LSH.active`).
  - `make openapi`: the `Trace` schema gains the field; TS contracts regenerated.

## Post-completion addition (2026-12-22, from F6): recording internal values

The sandbox driver can read a program's variables after each step (`driver/internals.py`,
`aiplc_plc.debug`), in a task of its own. The engine, `trace.v1` and the simulator version are unchanged.
See B4's note and [ADR-0019](../adr/0019-record-internal-values-for-display.md).

**Candidate (found here, older than F6):** if the driver's process is paused for more than about 0.5 s as a
scenario starts, the runner catches up without giving other tasks a turn, and its polling check can end the
run as `plant_not_polled`. No verdict can be wrong because of it. Seen once, in
`test_a_trace_whose_verdict_disagrees_with_the_worker_is_an_error`, whose PLC shares that process.

---

# B3 — Accounts, Organisations & Projects

**Status:** COMPLETE (17 Dec on `feature/b3-accounts-auth`) · **Gating ADRs:** 0010, 0013, 0014, 0015 (all Accepted) · **Frontend pair:** F3 · **Target window:** 19–24 Jan

## Objective

Give every record an owner: our own authentication service in the API (ADR-0013), organisations
with roles and invitations, tenancy enforced in the service layer, and the database and job-queue
foundations every later phase builds on.

## Scope

Revised 17 Dec when ADR-0013 replaced the managed provider with our own service (the original
scope had provider JWTs and provider webhooks).

- **Decide and record** ADR-0013 (own authentication service; supersedes ADR-0010's managed
  provider bullet), ADR-0014 (SQLAlchemy 2 + Alembic) and ADR-0015 (Taskiq with a Redis Streams
  broker, pulled forward from B4 because account emails need the queue).
- **Contracts first:** [`auth.v1`](../specs/auth.md), [`organizations.v1`](../specs/organizations.md),
  [`projects.v1`](../specs/projects.md) and the [session policy](../specs/session-policy.md).
- **Database layer:** async engine, session per request, Alembic migrations, naming conventions,
  UUIDv7 ids, `timestamptz`, `created_at`/`updated_at`, archive columns.
- **Identity:** users (own UUID keys; `external_identities` ready for Google later), Argon2id
  passwords with NIST 800-63B rules and a local common-password list, opaque server sessions in
  a hardened cookie (idle 24 h, absolute 14 days, rotation, list and revoke), email verification,
  password reset, optional TOTP MFA with recovery codes, step-up within 10 minutes, Origin check
  on state-changing requests, no account enumeration, progressive rate limits in Redis, and an
  append-only audit log.
- **Tenancy:** organisations (personal and team), memberships with roles owner, admin and member,
  invitations by email, the active organisation per session; every later table carries
  `organization_id`; another tenant's records answer 404.
- **Email:** fastapi-mail over SMTP, sent by the worker through the job queue with idempotent send
  keys; Jinja2 templates (HTML and text); Mailpit in Compose for development.
- **Projects:** create, list (cursor, search), get, rename and describe, archive, restore.
- Readiness endpoint checking Postgres and Redis.
- `toolchain.v1` requires a session and is rate-limited per user. A temporary
  `AIPLC_TOOLCHAIN_ALLOW_ANONYMOUS` flag, refused in production, keeps the F1 playground working
  until F3 sends sessions; F3 removes it.
- **Cross-side (AGENTS.md Part 4):** the web app reaches the API through a Next.js rewrite of
  `/api/*`, so the session cookie is first-party. No auth screens (F3).

## References

[ADR-0010](../adr/0010-product-grade-baseline.md) · [ADR-0013](../adr/0013-own-authentication-service.md) ·
[ADR-0014](../adr/0014-sqlalchemy-and-alembic.md) · [ADR-0015](../adr/0015-taskiq-redis-streams-queue.md) ·
[Architecture §5](../architecture/overview.md) · `fastapi` skill (dependencies, `Annotated` aliases) ·
OWASP ASVS 5.0 (V6, V7, V8) · NIST SP 800-63B

## Dependencies

**Depends on:** B0 (B1/B2 not required). **Depended on by:** B4 onward; F3.

## Modules and services

`packages/core`: `db` (engine, session, base, models), `ids` (UUIDv7), `crypto` (AES-GCM),
`jobs` (`JobQueue`; the only module importing Taskiq), `ratelimit` (Redis), `identity`
(passwords, sessions, registration, verification, reset, MFA, audit), `tenancy`
(organisations, memberships, invitations), `authz` (`AuthorizationService`), `projects`
(`ProjectService`), `mail` (templates, sender, email task). `apps/api`: `auth`, `me`,
`organizations`, `projects` routers; request dependencies; Origin middleware. `apps/worker`:
the Taskiq worker.

## API work

**Contracts published as `auth.v1`, `organizations.v1` and `projects.v1`, consumed by F3.**

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/auth/register` · `/email-verification` · `/email-verification/resend` | Registration and email verification |
| `POST /v1/auth/sign-in` · `/sign-in/mfa` · `/sign-out` | Sign-in (with optional TOTP) and sign-out |
| `POST /v1/auth/password-reset` · `/password-reset/confirm` · `/password` | Reset and change password |
| `POST /v1/auth/reauthenticate` | Step-up within 10 minutes |
| `GET /v1/auth/sessions` · `DELETE /v1/auth/sessions/{id}` · `POST …/revoke-others` | Session list and revocation |
| `GET /v1/auth/mfa` · `POST …/totp/setup` · `…/totp/confirm` · `DELETE …/totp` · `POST …/recovery-codes` | TOTP MFA |
| `GET /v1/me` · `PATCH /v1/me` · `PUT /v1/me/active-organization` | Current user, memberships, active organisation |
| `POST /v1/organizations` · `GET`/`PATCH /v1/organizations/{id}` | Team organisations |
| `GET`/`PATCH`/`DELETE /v1/organizations/{id}/members[/{user_id}]` | Members, roles, leave |
| `POST`/`GET`/`DELETE /v1/organizations/{id}/invitations[/{id}]` · `POST /v1/invitations/accept` | Invitations |
| `GET`/`POST /v1/projects` · `GET`/`PATCH /v1/projects/{id}` · `POST …/archive` · `…/restore` | Projects |
| `GET /ready` | Readiness (Postgres, Redis) |

## Database work

Tables `organizations`, `users`, `external_identities`, `memberships`, `invitations`,
`sessions`, `auth_tokens`, `mfa_totp`, `recovery_codes`, `audit_events` (append-only, enforced by
a trigger), `email_deliveries`, `projects`; indexes led by `organization_id`; emails unique
case-insensitively; first Alembic migration with up and down.

## Background jobs and workers

The worker starts for real: Taskiq with a Redis Streams broker behind `JobQueue` (ADR-0015).
B3's only task sends email, idempotently, with retries, backoff and a dead-letter stream.

## Security and authorization work

- Passwords: Argon2id (OWASP parameters, rehash on sign-in), NIST rules, local blocklist.
- Sessions: hashed opaque tokens, `HttpOnly`/`Secure`/`SameSite=Lax`/`__Host-` cookie, idle and
  absolute timeouts, rotation on sign-in and privilege change, revocation on password change and
  reset.
- CSRF: `SameSite=Lax` plus an Origin allowlist on every state-changing request.
- No account enumeration (same responses, dummy hash for unknown accounts).
- Progressive rate limits in Redis per account and per IP; no permanent lockout.
- Single-use, hashed, expiring tokens (verification 24 h, reset 30 min, invitation 7 days).
- Step-up (10 minutes) for security settings now, and for approve and deploy in B9.
- Optional TOTP MFA with recovery codes; secrets encrypted at rest.
- Audit log of security and membership events; logs carry ids only.
- Tenant isolation enforced in services and tested for every endpoint.

## Verification-integrity considerations

Ownership established here becomes part of run provenance (who ran what) from B4. Starting a run
needs a verified email (`VerifiedUserDep`); approving and deploying need step-up (`RecentAuthDep`).

## Testing requirements

| Level       | Requirement |
| ----------- | ----------- |
| Unit        | Authorisation decisions; password policy and rehash; token hashing and expiry; TOTP replay; UUIDv7; rate-limit backoff; Origin check; settings validators |
| Integration | Migrations up, down, up; every auth flow; organisations and invitations; project CRUD with pagination; email task with the in-memory broker; redelivery sends no duplicate; one real-Redis queue test |
| Security    | Enumeration; CSRF and Origin rejection; expired and reused tokens; sessions revoked after reset; 429 with `Retry-After`; cross-tenant 404 on every route; 401 when unauthenticated; step-up refused when stale; anonymous flag refused in production |
| Contract    | `auth.v1`, `organizations.v1`, `projects.v1` in OpenAPI |

## Frontend dependencies

**F3 consumes** `auth.v1`, `organizations.v1` and `projects.v1` through the same-origin `/api`
rewrite.

## Integration dependencies

Postgres and Redis from Compose; Mailpit from Compose (local SMTP). No third-party account.

## Definition of Done

1. [x] ADR-0013, ADR-0014 and ADR-0015 accepted; specs `auth.v1`, `organizations.v1`, `projects.v1`
   and the session policy written.
2. [x] Migrations create every table; up and down tested.
3. [x] Register, verify, sign in (with optional TOTP) and sign out work; the session cookie meets
   the policy; registration creates a personal organisation.
4. [x] Password reset, password change and session list and revoke work; reset and change revoke
   other sessions.
5. [x] Invitations and roles work; cross-tenant access returns 404 on every route, proven by tests.
6. [x] Rate limits, Origin checks and anti-enumeration proven by tests; the audit log records every
   listed event.
7. [x] Email goes through the worker queue, idempotently; Mailpit locally.
8. [x] Project endpoints work with pagination and archive semantics; `toolchain.v1` requires a
   session (temporary development flag documented).
9. [x] Seed script creates a demo user, organisations and projects; `GET /ready` checks Postgres
   and Redis.
10. [x] ASVS 5.0 checklist in the implementation notes, each requirement met or deferred with a
    reason.

## Exit criteria

- F3 can register, sign in and manage projects and members against the real API.
- Every later table has a tenancy pattern to follow; every later task has a queue to use.

## Deferred items

- **Candidate / Deferred:** Google sign-in (the `external_identities` table is ready); passkeys
  (WebAuthn); mandatory MFA for approvers; a "This is a shared computer" sign-in choice with short
  lifetimes for lab PCs ([session policy](../specs/session-policy.md)); email address change;
  deleting projects; a user-facing security-events view; a breached-password check against an
  online k-anonymity service (no external calls for now).
- **B4:** periodic sweeper that re-enqueues work stuck in `queued` (ADR-0015).
- **B12:** email deliverability (domain mailbox, SPF, DKIM, DMARC); audit-log retention;
  account deletion and data export.
- SSO and billing (product overview: Later).
- **Candidate (from the ASVS review):** ~~mandatory MFA for approvers~~ (done in B9, V6.3.3);
  emails on MFA changes and suspicious sign-ins (V6.3.5, V6.3.7); a concurrent-session cap if
  abuse is seen.

## Implementation notes (2026-12-17)

- **Decisions taken with the developer (17 Dec).** Own authentication service, no managed
  provider (ADR-0013); SQLAlchemy 2 + Alembic (ADR-0014); Taskiq with `RedisStreamBroker` behind
  `JobQueue`, under the eight conditions in ADR-0015; the full membership API (teams move to
  Version 1); idle 24 h and absolute 14 days, with the reasoning corrected to ASVS 5.0 V7.1.1,
  V7.3.1 and V7.3.2 in the [session policy](../specs/session-policy.md); a temporary
  `AIPLC_TOOLCHAIN_ALLOW_ANONYMOUS` flag for the F1 playground, refused in production and removed
  in F3.
- **Libraries.** Exact pins for the pre-1.0 and security-critical ones: `taskiq==0.13.0`,
  `taskiq-redis==1.2.4`, `pwdlib[argon2]==0.4.2`, `fastapi-mail==1.6.9` (released 17 Dec, MIT,
  maintained). Bounded ranges for SQLAlchemy 2.1, Alembic, psycopg 3 (LGPL-3.0, used unmodified),
  redis-py, pyotp, cryptography and Jinja2. All are in the third-party register. The common
  password list is the NCSC top 100 000 (46 483 entries once those too short for the policy are
  removed), vendored gzipped.
- **Queue.** Stream `aiplc:jobs`, consumer group `aiplc-workers`; a message is acknowledged only
  after its task finishes; retries with backoff up to a maximum attempt count, then the message
  goes to `aiplc:jobs:dead` and is logged. Enqueueing happens in `UnitOfWork` after commit. The
  email task takes a `pg_advisory_xact_lock` on its send key and checks `email_deliveries`
  first, so a redelivered message never sends twice (tested). Only `aiplc_core.jobs` imports
  Taskiq. The end-to-end check below finished with nothing pending and an empty dead-letter
  stream.
- **Cross-side work (AGENTS.md Part 4), also recorded under F3.** `next.config.ts` rewrites
  `/api/:path*` to `AIPLC_API_ORIGIN` (fixed at build time), and the web client's base URL is
  `${location.origin}/api`, so the session cookie is first-party and auth needs no CORS.
  `AIPLC_API_ORIGIN` replaces `NEXT_PUBLIC_API_URL`. The playground and plants live tests and
  the CI integration job go through the rewrite. No auth screens were built.
- **Test infrastructure.** Database and Redis tests run by default against real services
  (`make services`; Postgres 17 and Redis 8 service containers in CI) and fail loudly, rather
  than skip, when the services are down. `AIPLC_TEST_DATABASE_URL` and `AIPLC_TEST_REDIS_URL`
  override the defaults; the session fixture creates and migrates `aiplc_test`, each test
  truncates every table, and Redis uses database 15. CI also runs `alembic upgrade head` and
  `alembic check`.
- **Fixes found along the way.**
  - Settings now read the repository's root `.env` whatever the working directory
    (`apps/api` did not see it before).
  - The in-memory queue's `wait_all` yielded to the event loop only when work was pending and
    could spin; it now awaits `asyncio.sleep(0)` each pass.
  - Mailpit is pinned by tag and digest (`v1.35.1`), bound to 127.0.0.1 and limited to 64 MB.
- **Found by the ASVS review and fixed before closing.**
  - Recovery codes (about 60 bits) were stored as unsalted SHA-256; V6.5.2 requires a salted
    password hash below 112 bits. They are now Argon2id hashes.
  - Responses had no caching header; every response now carries `Cache-Control: no-store`
    unless an endpoint sets its own (V14.3.2). TOTP secrets and recovery codes are in response
    bodies.
  - Re-authentication and turning MFA off did not rotate the session token; both do now
    (V7.2.4).
  - Ending another session or all other sessions did not need step-up; it does now (V7.5.2).
    Ending the current session is signing out and does not.
  - Failed authorization was not logged. Every 401, 403, 404 and 429 now logs `request.denied`
    with the code and route, and every log line of a signed-in request carries `user_id`
    (V16.3.2).
- **Deviations from the plan.**
  - The in-process `SlidingWindowRateLimiter` was removed rather than kept as a unit-test
    fallback: every limit, including the compile limit (now per user), is in Redis, and the
    tests use a real Redis.
  - Approving and deploying do not exist yet, so step-up is proven on the MFA and session
    endpoints; B9 attaches `RecentAuthDep` to approve and deploy.
- **Verification.** Full Python suite, web suite (534 tests), lint, pyright strict and the
  OpenAPI and contract checks pass. An end-to-end script against the running API, worker,
  Postgres, Redis and Mailpit passed every step: register, open the link from Mailpit, verify,
  sign in, set up TOTP, sign out, sign in with TOTP, create, rename and archive a project,
  invite a second user who accepts, the second user getting 404 on a project outside their
  organisation and 403 on an owner-only action, a reset revoking the old session, an Origin-less
  POST getting 403, and `GET /ready`. The playground (7) and plants (1) live Playwright tests
  pass through the `/api` rewrite against the real compiler image.

### ASVS 5.0 checklist (Level 2: V6 authentication, V7 sessions, V8 authorisation, and related)

Met means implemented and covered by a test or a spec. Level 3 items are listed only where B3
meets them anyway or where they shaped a decision.

**V6 Authentication**

| Req | Level | Status | How, or why deferred |
| --- | --- | --- | --- |
| 6.1.1 | L1 | Met | Rate limits, backoff and anti-automation documented in `auth.md` §9 |
| 6.1.2 | L2 | Met | Context-specific words documented: the email address, its local part, "zoralogic" (`auth.md` §4) |
| 6.1.3 | L2 | Met | One pathway in B3 (password, then optional TOTP or a recovery code), documented in `auth.md` §7 |
| 6.2.1 | L1 | Met | Minimum 8 characters after NFKC normalisation |
| 6.2.2, 6.2.3 | L1 | Met | `POST /v1/auth/password` needs the current and the new password |
| 6.2.4 | L1 | Met | NCSC top 100 000 list, filtered to the policy's minimum length |
| 6.2.5 | L1 | Met | No composition rules |
| 6.2.6, 6.2.7 | L1 | Met (F3) | Every password field is `type=password` with a Show/Hide toggle, paste and password managers allowed, and `autocomplete` set. The API puts no limit on either |
| 6.2.8 | L1 | Met | No truncation or case change; NFKC normalisation only, as NIST SP 800-63B recommends |
| 6.2.9 | L2 | Met | Up to 128 characters |
| 6.2.10 | L2 | Met | No forced rotation |
| 6.2.11 | L2 | Met | Context words rejected (`check_password`) |
| 6.2.12 | L2 | Partly met | The local list comes from breach corpora (NCSC/Pwned Passwords top 100k); a full breached-password check would need an external call, ruled out for now (Candidate) |
| 6.3.1 | L1 | Met | Per-account and per-IP sliding windows with progressive backoff in Redis, never a permanent lock (tested) |
| 6.3.2 | L1 | Met | No default accounts; the seed script refuses to run in production |
| 6.3.3 | L2 | **Met for deployment approval (B9); elsewhere a documented deviation** | MFA is optional in B3 by the developer's decision. The rationale and mitigating controls are in `auth.md` §7.6, as 6.3.3 allows. Since B9, approving a deployment needs a TOTP or recovery code entered within the last 10 minutes |
| 6.3.4 | L2 | Met | No undocumented pathways; the route sweep test classifies every route as public or protected |
| 6.3.5, 6.3.7 | L3 | Partly | A password change emails the owner; notice of suspicious sign-ins and of MFA changes is a Candidate |
| 6.3.8 | L3 | Met | Same responses and comparable timing for unknown accounts (dummy hash; tested) |
| 6.4.1 | L1 | Met | No system-generated passwords; email tokens are random, single-use and expire |
| 6.4.2 | L1 | Met | No hints or secret questions |
| 6.4.3 | L2 | Met | A reset starts no session and leaves MFA on; the next sign-in still asks for the code |
| 6.4.4 | L2 | Met (B13) | Recovery codes or staff-led email and password proof with 24 hours to cancel ([ADR-0018 §6](../adr/0018-platform-administration.md)) |
| 6.5.1 | L2 | Met | TOTP steps and recovery codes are usable once (last used step stored; codes marked used) |
| 6.5.2 | L2 | Met | Recovery codes are Argon2id hashes (fixed in this phase) |
| 6.5.3, 6.5.4 | L2 | Met | `secrets` for codes and TOTP seeds; codes carry about 60 bits |
| 6.5.5 | L2 | Met | TOTP 30-second step, one step of drift either way |
| 6.5.6, 6.5.8 | L3 | Met | TOTP can be turned off and codes regenerated (step-up); server clock only |
| 6.6.x | L2 | Not applicable | No out-of-band authenticators. Email links verify the address and reset the password; they never sign anyone in |
| 6.8.x | L2 | Not applicable | No identity provider in B3 (Google sign-in is Deferred; `external_identities` is ready) |

**V7 Session management**

| Req | Level | Status | How, or why deferred |
| --- | --- | --- | --- |
| 7.1.1 | L2 | Met | [Session policy](../specs/session-policy.md): idle 24 h, absolute 14 days, the reasons |
| 7.1.2 | L2 | Met | Session policy: no maximum number of concurrent sessions, and why that is acceptable |
| 7.1.3 | L2 | Not applicable | No federation |
| 7.2.1 | L1 | Met | Every request resolves the token hash in Postgres |
| 7.2.2, 7.2.3 | L1 | Met | Opaque reference tokens, `secrets.token_urlsafe(32)` (256 bits); only the SHA-256 hash is stored |
| 7.2.4 | L1 | Met | New token on sign-in, MFA completion, re-authentication, password change, MFA on and off, and organisation switch; the old token stops working (tested) |
| 7.3.1, 7.3.2 | L2 | Met | Idle and absolute expiry enforced on every request (tested) |
| 7.4.1 | L1 | Met | Sign-out and expiry revoke the server record |
| 7.4.2 | L1 | Met (B13, B12) | Suspension and scheduling deletion revoke all sessions in the same transaction. |
| 7.4.3 | L2 | Met (F3) | A password change ends every other session and a reset ends all of them; after turning MFA on or off, the settings screen offers to sign out every other session |
| 7.4.4 | L2 | Met (F3) | Sign out is in the account menu of the header on every authenticated page |
| 7.4.5 | L2 | Met (B13) | Staff can revoke one user's sessions or every session through the admin API or CLI |
| 7.5.1 | L2 | Met | MFA changes need step-up; a password change needs the current password; email change does not exist yet (Candidate) |
| 7.5.2 | L2 | Met | List sessions; ending another session needs step-up (fixed in this phase) |
| 7.5.3 | L3 | Met | Step-up before approving a deployment (B9, `require_recent_mfa`) |
| 7.6.x | L2 | Not applicable | No identity provider |

**V8 Authorisation**

| Req | Level | Status | How |
| --- | --- | --- | --- |
| 8.1.1 | L1 | Met | Roles and rules in `organizations.v1` §2; tenancy rule in `api-conventions.md` §5 |
| 8.1.2 | L2 | Met | Field rules documented (for example, only owners change roles to or from owner; a member edits their own display name only) |
| 8.2.1 | L1 | Met | Role checks in `AuthorizationService`, deny by default |
| 8.2.2 | L1 | Met | Every org and project query is scoped by `organization_id` and membership |
| 8.2.3 | L2 | Met | Request models list writable fields only; ids, roles and owners are not writable through generic updates |
| 8.3.1 | L1 | Met | Enforced in the service layer behind the API |
| 8.3.2 | L3 | Met | Roles are read from Postgres on every request, so a change applies at once |
| 8.4.1 | L2 | Met | Another tenant's resources answer 404; a parametrised test covers every tenant route |

**Related requirements**

| Req | Level | Status | How, or why deferred |
| --- | --- | --- | --- |
| 2.4.1 | L2 | Met | Rate limits on every unauthenticated flow, compile and resends |
| 3.3.1–3.3.4 | L1–L2 | Met | `__Host-zl_session` in production: `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain` (tested) |
| 3.4.3–3.4.6 | L1–L2 | Met (F3) | Pages: CSP with `frame-ancestors 'none'`, `nosniff` and `Referrer-Policy` from Next.js `headers()` (`auth.md` §12.3); `'unsafe-inline'` scripts are accepted at L2, a nonce policy is a B12 Candidate. `/api`: Next.js `headers()` does not reach rewritten responses, so the API sends `nosniff` and `default-src 'none'; frame-ancestors 'none'` itself (F3) |
| 3.4.1 | L1 | Deferred to B12 | HSTS at the TLS edge |
| 3.4.2 | L1 | Met | CORS allows only the configured origins (none needed for the same-origin web app) |
| 3.5.1 | L1 | Met | Origin (or Referer) allowlist on every state-changing request, plus `SameSite=Lax` (tested) |
| 3.5.3 | L1 | Met | No state change on `GET` |
| 11.4.2 | L2 | Met | Argon2id, m=19 MiB, t=2, p=1, rehash on sign-in when parameters change |
| 11.5.1 | L2 | Met | `secrets` for every token, code and salt; AES-GCM (random 96-bit nonce) for TOTP secrets |
| 14.3.1 | L1 | Met (F3) | Sign-out, an expired session and a failed sign-out call clear the query cache, the playground drafts and a pending invitation token, in every tab (`auth.md` §12.2). No `Clear-Site-Data`: every API response is `no-store`, so the HTTP cache holds nothing authenticated |
| 14.3.2 | L2 | Met | `Cache-Control: no-store` on every response (fixed in this phase) |
| 16.2.1 | L2 | Met | Structured logs with time, request id, route and user id; audit events record who, when, IP and user agent |
| 16.2.5 | L2 | Met | No passwords, tokens or codes in logs or audit details; validation errors never echo values |
| 16.3.1 | L2 | Met | Audit events for every sign-in success and failure, sign-out, verification, reset, password change, MFA change, step-up and session revocation |
| 16.3.2 | L2 | Met | `request.denied` for every 401, 403, 404 and 429 (fixed in this phase) |
| 16.3.3 | L2 | Met | Untrusted origins and rate-limit hits are logged |
| 16.4.2 | L2 | Partly met | `audit_events` is append-only (database trigger). Shipping logs to a separate system and audit retention are B12 |

### F3 follow-up (2026-12-18)

Backend changes made in F3 (`feature/f3-auth-projects-workspace`) because the web app's result
needed them (AGENTS.md Part 4); also recorded in the F3 implementation notes.

- **Anonymous compile flag removed.** `AIPLC_TOOLCHAIN_ALLOW_ANONYMOUS` is gone from `Settings`,
  its production check, `.env.example`, the development guide and CI. `require_caller` now
  returns the user id and every compile is limited per user. The HTTP tests of
  `toolchain.v1` replace the session check with a fixed user through a dependency override; the
  access tests still use real sessions. `openapi.json` changed only in the 401 descriptions.
- **API security headers.** The B3 plan assumed the web origin's headers would also cover
  `/api`. They do not: Next.js `headers()` is not applied to responses proxied by a rewrite
  (checked against the real API). `ResponseHeadersMiddleware` (replacing `NoStoreMiddleware`)
  now adds `X-Content-Type-Options: nosniff` and, on everything but HTML,
  `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, beside `no-store`.
  Tests in `test_security.py`; the ASVS rows above are updated.

---

# Modular backend restructure (between B3 and B4)

**Status:** COMPLETE: merged to `main` (PR #10, 18 Dec) · **Gating ADR:** [0017](../adr/0017-modular-monolith-backend.md) (Accepted) · **Frontend pair:** none (no API change) · **Branch:** `refactor/modular-backend` · **Must finish before:** B4 starts

## Objective

Reorganise the backend into the modular monolith of ADR-0017 **without changing any behaviour**:
every feature becomes a module that owns its routes, schemas, logic, tables, jobs and templates;
shared infrastructure moves to `aiplc_core.kernel`; `apps/api` and `apps/worker` only assemble;
import-linter enforces the boundaries in CI. B4 then builds `modules/runs/` from day one.

This is not a roadmap phase with a frontend pair and is not started with `/start-phase`. It runs in
one dedicated session from a prompt, after B3 is merged (done: PR #9). It can run while a frontend
phase is in progress, because the API contract does not change.

## Non-negotiable: zero behaviour change

- No endpoint, path, method, status code, header, cookie, error code, response field or
  `operationId` changes. `apps/api/openapi.json` stays **byte-identical**
  (`uv run python -m aiplc_api.export_openapi --check`). Route registration order is preserved,
  because it sets the order of paths in the OpenAPI document.
- No table, column, index, constraint, enum value, audit event type, email subject or email body
  changes. `alembic check` against a fully migrated database reports **no differences**. No new
  migration file is created.
- No test is deleted, skipped or weakened, and no assertion changes. Only imports, file locations
  and fixtures move. The set of test function names before and after is identical.
- Settings keep their names (`AIPLC_*`). The worker's job names stay the same (`email.send`).
- Anything that looks wrong while moving code is written down as a Candidate, not fixed here. One
  concern per change keeps the diff reviewable.

## File mapping

Moves use `git mv` so history follows the files (`git log --follow`). No compatibility shims: every
import is updated in the same commit as its move.

### Kernel (`packages/core/src/aiplc_core/kernel/`)

| Today | Becomes |
| ----- | ------- |
| `config.py`, `logging.py`, `ids.py`, `crypto.py`, `errors.py`, `pagination.py`, `ratelimit.py`, `uow.py`, `jobs.py` | `kernel/<same name>.py` |
| `db/base.py`, `db/engine.py`, `db/__init__.py` | `kernel/db/` (`utcnow` may move to `kernel/clock.py`; re-export it from `kernel/db` only if that keeps the diff smaller) |
| `mail/outbox.py`, `mail/sender.py`, `mail/render.py`, `mail/job.py`, `mail/__init__.py` | `kernel/mail/` |
| `mail/templates/_base.html`, `_button.html` | `kernel/mail/templates/` (shared layouts) |
| `EmailDelivery` (in `db/models.py`) | `kernel/mail/models.py` |
| `RequestMeta` (in `identity/audit.py`) | `kernel/http/request.py`, with `client_ip` from `apps/api/.../security.py` |
| `ErrorResponse`, `ERROR_RESPONSES`, `responses_for` (in `apps/api/.../errors.py`) | `kernel/http/errors.py` (the handlers and the normalisation middleware stay in `apps/api`) |
| Generic dependencies in `apps/api/.../deps.py` (`DbDep`, `UowDep`, `SettingsDep`, `MetaDep`, access to the kernel) | `kernel/http/deps.py`. The kernel never sees the modules: each module's `deps.py` returns its own services from `request.app.state.modules.<name>` |
| `services.py` (`Services`, `build_services`) | `kernel/app.py` (`Kernel`, `build_kernel`) plus `modules/__init__.py` (`Modules`, `build_modules`) |
| `registry.py` | removed: the kernel registers `email.send`; each module's `jobs.py` registers its own jobs |

### Modules (`packages/core/src/aiplc_core/modules/`)

| Module | Takes from today |
| ------ | ---------------- |
| `audit` | `AuditEvent` table; `record()`; the append-only trigger stays in the existing migration |
| `identity` | `User`, `ExternalIdentity`, `UserSession`, `AuthToken`, `TokenPurpose`, `MfaTotp`, `RecoveryCode`; `identity/accounts.py`, `sessions.py`, `passwords.py`, `mfa.py`, `tokens.py` (into `services/`); `identity/data/`; `routes/auth.py` (into `api.py` + `schemas.py`); the user and session dependencies from `deps.py` (`CurrentUserDep`, `VerifiedUserDep`, `RecentAuthDep`, `AuthDep`, `OptionalUserDep` …) into `deps.py`; `set_session_cookie` and cookie helpers from `security.py`; templates `verify_email`, `password_reset`, `password_changed`, `account_exists`; the `auth.*` audit types; `normalize_email` (public) |
| `organizations` | `Organization`, `Membership`, `Invitation`, `Role`; `tenancy.py` (split into `services/organizations.py`, `memberships.py`, `invitations.py`); `authz.py` (public: `membership_for`, `require`, `Action`, `Role`); `routes/organizations.py` and `routes/me.py`; organisation dependencies from `deps.py`; template `invitation`; the `org.*` audit types; implements identity's hooks |
| `projects` | `Project`; `projects.py`; `routes/projects.py` |
| `plants` | `routes/plants.py` (router and schemas); builds the `PlantRegistry` from `aiplc_simulator` |
| `toolchain` | `routes/toolchain.py` (router and schemas); builds the `CompilerService` from `aiplc_plc` |

### Stays in `apps/api/src/aiplc_api/` (HTTP platform and composition)

`main.py` (app factory: middleware, error handlers, mounting each module's routers in today's
order: health, auth, me, organizations, projects, toolchain, plants), `request_id.py`,
`errors.py` (handlers and `ErrorNormalizationMiddleware` only), `security.py` (`OriginCheckMiddleware`,
`NoStoreMiddleware` only), `routes/health.py` (readiness checks the kernel's dependencies),
`export_openapi.py`, `seed.py` (development only; it uses modules' public services; any direct
table access that remains is an import-linter exception listed with its reason).

### Stays in `apps/worker/src/aiplc_worker/`

`app.py` builds the kernel, calls `build_modules`, registers the kernel's `email.send` and each
module's jobs. `__main__.py` unchanged.

### Migrations

`packages/core/src/aiplc_core/migrations/` stays where it is (outside the kernel). `env.py` imports
`aiplc_core.modules`, which imports every module and so registers every table on the kernel's
metadata. The existing revision file is not edited.

### Email templates

Template names stay exactly as they are today (`verify_email`, `invitation` …), so send keys and
queued payloads keep their format. The kernel renderer loads from a registry of template folders
that each module registers when it is imported (its `__init__.py` imports its `emails.py`, as it
imports its `models.py`; a Jinja `ChoiceLoader` of `PackageLoader`s, with the kernel's shared
layouts available to all). A duplicate template name across modules fails at start-up.

### Tests

| Today | Becomes |
| ----- | ------- |
| `packages/core/tests/test_config.py`, `test_crypto.py`, `test_errors.py`, `test_ids.py`, `test_jobs.py`, `test_ratelimit.py`, `test_email_job.py` | `packages/core/tests/kernel/` |
| `packages/core/tests/test_passwords.py` | `packages/core/tests/modules/identity/` |
| `packages/core/tests/test_authz.py` | `packages/core/tests/modules/organizations/` |
| `packages/core/tests/test_migrations.py` | stays at `packages/core/tests/` (whole database) |
| `apps/api/tests/test_auth.py` | `apps/api/tests/modules/identity/` |
| `apps/api/tests/test_organizations.py` | `apps/api/tests/modules/organizations/` |
| `apps/api/tests/test_projects.py`, `test_plants.py`, `test_toolchain.py` | `apps/api/tests/modules/<name>/` |
| `apps/api/tests/test_security.py`, `test_errors.py`, `test_request_id.py`, `test_health.py`, `test_export_openapi.py` | stay at `apps/api/tests/` (cross-cutting platform behaviour) |

`conftest.py` files stay at the test roots; a module folder gets its own `conftest.py` only for
fixtures nothing else uses. Test function names do not change.

## Enforcement (import-linter)

Add `import-linter` as a pinned dev dependency, its contracts in the root `pyproject.toml`
(`[tool.importlinter]`), a `make lint-imports` target that `make lint` and `make check` call, and a
step in the CI Python job. Contracts:

1. **Kernel stays below modules** (`forbidden`): `aiplc_core.kernel` may not import
   `aiplc_core.modules`, `aiplc_api` or `aiplc_worker`.
2. **Module dependency order** (`layers`, top to bottom): `projects`, then `organizations`, then
   `plants | toolchain` (independent siblings), then `identity`, then `audit`. Lower layers can
   never import higher ones, directly or indirectly.
3. **Feature independence** (`independence`): `projects`, `plants` and `toolchain` do not import
   each other (B4's `runs` will be the first module allowed to use all three).
4. **Private internals** (`protected`), one contract per module: the submodules of
   `aiplc_core.modules.<name>` may be imported only by `aiplc_core.modules.<name>` itself. Everyone
   else, the apps included, imports the module root. If wildcards cannot express this cleanly in the
   pinned version, write a small custom contract (import-linter supports them) or a test that walks
   the import graph with grimp; do not drop the rule.
5. **Engines stay framework-free** (`forbidden`, with `include_external_packages = true`):
   `aiplc_plc`, `aiplc_simulator`, `aiplc_ladder` and `aiplc_agent` may not import `aiplc_core`,
   `aiplc_api`, `aiplc_worker`, `fastapi` or `sqlalchemy`.

Every `ignore_imports` entry carries a comment with its reason. Show each contract failing once (a
deliberate bad import on a scratch commit that is then dropped) so we know it bites.

## Steps (one commit each, `make check` green after every one)

1. **Baseline.** On a fresh branch from `main`, run and record in the implementation notes: the
   pytest count and the sorted list of test function names, total coverage, the SHA-256 of
   `apps/api/openapi.json`, `alembic check` on a migrated database, and the line count of the
   backend. These are the numbers the end state must match.
2. **Docs first.** Read ADR-0017 and this section in full; add the "Backend structure" section to
   `docs/architecture/overview.md` (module dependency diagram in Mermaid, kernel, composition
   roots) and an "Adding a backend module" checklist to `docs/guides/development.md`.
3. **Tooling.** Add import-linter with contract 1 only (the one that holds today). *Corrected
   2026-12-18: contract 5 did not hold, because the engines imported `aiplc_core` (see the
   ADR-0017 correction); it is added in step 8b.*
4. **Kernel.** Move the kernel files and update every import. Add `kernel/app.py` (`Kernel`,
   `build_kernel`) and `kernel/http/`. No module exists yet; the apps keep working through updated
   imports.
5. **`audit` module.** Table, `record()`, open string audit types (`<area>.<event>`); the identity
   and organisation enums move with their modules in steps 6 and 7 (values unchanged).
6. **`identity` module.** Tables, services, router and schemas, dependencies, cookie helpers,
   templates, data, hooks (`UserRegisteredHook`, `ActiveOrganizationResolver`) with a no-op
   default; public `clear_active_organization` and `normalize_email`.
7. **`organizations` module.** Tables, services, authorisation, `/me` and organisation routers,
   invitation template; implements identity's hooks. Registration must still create the personal
   organisation in the same transaction: the existing registration tests prove it.
8. **`projects` module.**

   **Step 8b: engines framework-free** (added 2026-12-18). Engine errors get framework-free bases
   (`PlcError`, `SimulatorError`) with the same class names, messages and details; the `plants`
   and `toolchain` modules own the tables that map them to their current error codes and statuses
   and translate at the module boundary. Engines log through `structlog` directly; the code that
   reads `Settings` (reference-suite wiring, the `aiplc-sim` entry point) moves to the `plants`
   module. `aiplc-core` leaves the engines' dependencies, and contract 5 is added with no
   `ignore_imports`.
9. **`plants` and `toolchain` modules.**
10. **Registry and composition roots.** `modules/__init__.py` with `Modules` and `build_modules`
    (wires hooks, builds in dependency order); `apps/api/main.py` mounts routers in today's order;
    `apps/worker/app.py` registers jobs; `migrations/env.py` imports `aiplc_core.modules`. Remove
    `services.py`, `deps.py`, `registry.py` and the old `routes/` files that are now empty.
11. **Tests.** Move tests to the mirrored layout (moves only).
12. **Full enforcement.** Add contracts 2, 3 and 4; prove each one fails on a deliberate bad import,
    then drop that scratch commit.
13. **Docs and rules.** Update `AGENTS.md` Part 4 with one line ("Backend code follows ADR-0017:
    new features are modules; import-linter enforces it"), `docs/README.md`, the B4 to B12 sections
    of this roadmap (each names the module it creates or changes: B4 `runs`, B5 `agent`, B8 `exports`,
    B9 `deployments`, B10 `plants`, B11 `evaluation`, B12 `admin` and `usage`), the third-party
    register (import-linter) and `CHANGELOG.md`.
14. **Verify and close** (gates below), tick the Definition of Done, add implementation notes with the
    before and after numbers, and give the PR title and description (AGENTS.md §1.3).

## Verification gates (all must pass)

- `make check` passes: ruff, ruff format, pyright strict (0 errors), pytest, import-linter, the web
  checks and the OpenAPI check.
- Same test count; identical sorted list of test function names; no `skip` or `xfail` added;
  coverage not lower than the baseline.
- `apps/api/openapi.json` byte-identical (same SHA-256); `packages/ts-contracts` regenerates with no
  diff.
- `alembic check` on a database migrated to head: no differences. `alembic upgrade head` on an empty
  database and `downgrade base` still work (`test_migrations.py`).
- Live smoke on the Compose stack (`make services`, `make api`, `make worker`): register, receive the
  verification email in Mailpit and verify, sign in, create an organisation and a project, invite a
  member (invitation email arrives), compile in the playground, open a plant and its trace. Record
  the result in the implementation notes.
- The CI live tests for the playground and plants (P1, P2) pass against the restructured API.
- `git log --follow` works on a moved file (spot-check `accounts.py`).

## Definition of Done

1. [x] Baseline numbers recorded before the first move.
2. [x] Kernel, modules and composition roots match ADR-0017's layout; no leftover `routes/`,
   `services.py`, `deps.py`, `registry.py` or `db/models.py` (only `routes/health.py` stays, as
   mapped).
3. [x] The identity–organisations cycle is gone: identity imports nothing from organizations
   (contract 2 proves it); registration still creates the personal organisation atomically.
4. [x] import-linter contracts 1 to 5 pass in `make check` and CI; each was shown to fail on a
   deliberate bad import; every ignore has a written reason.
5. [x] All verification gates pass; before and after numbers in the implementation notes.
6. [x] Architecture overview, development guide ("Adding a backend module"), AGENTS.md, roadmap B4
   to B12 module names, third-party register and CHANGELOG updated.
7. [x] Merged to `main` before B4 starts (PR #10, 18 Dec).

## Deferred items

- In-process domain events (only if hooks multiply; ADR-0017 rule 7).
- Splitting a module into its own uv package or service (ADR-0017 option 3; deployments is the
  likely first candidate, at B9 or later).
- Renaming existing tables to show their owner (no value now; new tables are named clearly).

## Implementation notes

### Baseline (2026-12-18, before the first move; `main` at `a88426f`)

| Measure | Value |
| ------- | ----- |
| `uv run pytest` (default markers) | 496 passed, 13 deselected (integration), 0 skipped, 0 xfail |
| Collected node ids (sorted) | 496; SHA-256 prefix `ce1af0c1bf6b892c` |
| Distinct test functions (node ids without parameters) | 336; SHA-256 prefix `e853a9633ded4efc` |
| Coverage (`pytest --cov`, whole repository) | 91.68 % (8,746 statements, 728 missed) |
| Coverage of `packages/*/src` and `apps/*/src` only | 88.70 % (5,221 statements, 590 missed) |
| `apps/api/openapi.json` SHA-256 | `5fabf5774f19ca57e412ab985ac8a1344b69f55f182e2834ced457b50990416b` |
| `alembic upgrade head` then `alembic check` (fresh database) | "No new upgrade operations detected." |
| Backend Python (`packages/core/src`, `apps/api/src`, `apps/worker/src`) | 53 files, 6,214 lines |
| `make check` | passes (ruff, pyright 0 errors, pytest, web lint/types/tests, OpenAPI and contracts checks) |

### After (2026-12-18, branch head)

| Measure | Before | After |
| ------- | ------ | ----- |
| `uv run pytest` (default markers) | 496 passed, 13 deselected | 518 passed, 13 deselected: the same 496 plus 22 new engine-error mapping tests; no skip or xfail added |
| Test function names | 336 distinct | The same 336 names with the same count per file. Node ids changed only by file moves. Plus 6 new names in `test_toolchain_errors.py` and `test_plants_errors.py` (2 of their 8 functions share a name with an existing API test) |
| Coverage, whole repository | 91.68 % (8,746 / 728 missed) | 91.91 % (9,185 / 743 missed) |
| Coverage, `src` only | 88.70 % (5,221 / 590 missed) | 89.19 % (5,585 / 604 missed) |
| `apps/api/openapi.json` SHA-256 | `5fabf577…0416b` | identical; `pnpm contracts:check` reports no diff |
| `alembic check` (fresh database) | no operations | no operations; no new revision |
| Backend Python (core, api, worker `src`) | 53 files, 6,214 lines | 94 files, 7,238 lines (per-module `__init__`, `module.py`, `deps.py`, `schemas.py`; engine-error tables) |
| Engine Python (`plc`, `simulator`, `ladder`, `agent` `src`) | 4,394 lines | 4,412 lines |
| import-linter | none | 10 contracts kept: 1, 2, 3, 4 (one per module, six in all) and 5; 2 ignores, both with reasons |
| Docker integration (`make integration`, compiler image and OpenPLC v4 run locally) | not run | 13 passed |
| CI live tests P1 and P2 (`playground.live`, `plants.live`) against the restructured API | not run | 8 passed |
| `git log --follow` on `modules/identity/services/accounts.py` | | reaches `7e3eedc` (B3) |

**Live smoke** (Compose services, `fastapi run` and `python -m aiplc_worker`, 18 Dec): all 20
checks passed:
- **Account:** register (202); the verification email arrives in Mailpit and its token verifies
  (204); sign in (200); `/v1/me` shows the personal organisation, created by the registration
  hook.
- **Organisations and projects:** create a team organisation; switch to it; create and list a
  project; invite a member (201) and the invitation email arrives; list the members.
- **Toolchain:** compile a valid program on the real `aiplc/strucpp:1.0.0` (`ok: true`); compile
  errors come back as the result (200); a source over 64 KiB is 413 `payload_too_large`;
  toolchain info.
- **Plants:** the catalogue (2 plants); a plant detail with its ETag; its reference trace; an
  unknown plant is 404 `not_found`.

**Commits, one per step:**

| Step | Commit |
| ---- | ------ |
| 1 baseline | `e2b100d` |
| 2 docs | `e66c182` |
| 3 tooling | `0183a84` |
| 4 kernel | `6f372a9` |
| 5 to 8 modules | `0c9e6f8` audit, `6c17666` identity, `593273a` organizations, `12da354` projects |
| 8b engines | `883cca8` |
| 9 plants and toolchain | `f528c22` |
| 10 registry | `4539729`, and `d580750` for the worker per ADR-0017 rule 9 |
| 11 tests | `814cb20` |
| 12 contracts | `131d0b4` |
| 13 docs | the docs commit |

`make check` passed after every commit.

**Engines framework-free (step 8b, the ADR-0017 correction).** Before this branch, the engines
imported the kernel: their errors subclassed `AppError`, they logged through
`aiplc_core.logging`, and the simulator's reference wiring and CLI read `Settings`. The decision
of ADR-0017 is unchanged (correction note in the ADR). What changed:
- **Errors.** `aiplc_plc.errors.PlcError` and `aiplc_simulator.errors.SimulatorError` are plain
  exceptions with the same class names, messages, `details` and `logs`, and no code or status.
  `modules/toolchain/errors.py` and `modules/plants/errors.py` hold the table from each engine
  error to the `AppError` class it used to be. `toolchain_errors()` and `simulator_errors()`
  translate at the routes.
- **Mapping tests.** New tests check that every engine error is in the table with its former
  code, status, retryability, message and details. Two assertions moved there:
  - from `test_compiler.py::test_timeout_becomes_a_timeout_error`: `.status == 504` and
    `.retryable is True`;
  - from `test_compiler.py::test_docker_missing_means_compiler_unavailable`: `.status == 503`.

  Both now live in `test_toolchain_errors.py`, which also covers them in its table test. The
  compiler tests still assert the error types.
- **Logging.** The engines call `structlog.get_logger` with the same logger names. The output is
  the same, because the kernel's `get_logger` was a one-line wrapper. `structlog` is now a
  dependency of plc and simulator.
- **Configuration.** `open_scenario_runner` takes a `ReferenceToolchain` dataclass. The plants
  module's `reference_toolchain(settings)` builds it, with the same "AIPLC_PLC_RUNTIME_PASSWORD is
  not set" error.
- **CLI.** The `aiplc-sim` script now points at `aiplc_core.modules.plants.cli:main` and is
  declared in core's `pyproject.toml`. The parser, the run loop and the error output stay in the
  engine. `--help`, the missing-password run, the missing-command run and a `run` matched the
  baseline commit byte for byte, exit codes included.
- **Dependencies.** `aiplc-core` left the dependencies of plc, simulator, ladder and agent. Core
  now depends on plc and simulator, so the dependency only ever points one way. Contract 5
  passes with no `ignore_imports`.

**Decisions and deviations from the plan:**
- **Hooks.** Identity's `UserRegisteredHook` returns the new personal organisation's id, and
  identity sets `last_active_organization_id` itself. `ActiveOrganizationResolver` replaces
  `AccountService.default_organization_id`. The audit order is unchanged (`auth.registered`, then
  `org.created`, one transaction).
- **Organisations read users through identity's public functions** (rules 5 and 6):
  `users_by_ids`, `get_user`, `user_id_by_email`, `set_display_name`, `switch_organization`,
  `set_session_organization` and `clear_active_organization`. The results are the same.
  `list_members`, the member lookup and the "already a member" check now take two queries
  instead of one join.
- **`/v1/me`.** The organisations module serves it (`me_router`): the answer is mostly
  memberships, and identity cannot import organisations.
- **Routers.** Each module's dataclass holds its services, and its routers are exported from
  `__init__` and mounted by `main.py` in the old order. This avoids an import cycle (module →
  app → module).
- **Email templates register on import, not at build time.** Each module's `__init__` imports
  its `emails.py`, as it imports its `models.py`. That way the kernel's email job can render
  without building the modules, and a duplicate name still fails at start-up. The "Email
  templates" paragraph above is corrected to say so.
- **Small moves.** `_str_enum` (shared by `Role` and `TokenPurpose`) moved into the kernel as
  `str_enum`. `client_ip` moved from the API's `security.py` to `kernel/http/request.py`.
- **History of the `tenancy.py` split.** Git links `tenancy.py` to `services/invitations.py` at
  44 % similarity (`git log --follow -M40%`); `organizations.py` and `memberships.py` are new
  files. Whole-file moves follow at the default threshold.
- **The worker** builds the kernel and the modules like the API (ADR-0017 rule 9). Taskiq still
  starts and stops the broker. The plant registry now also loads in the worker; there is no
  worker image, and a missing `plants/` gives an empty catalogue.
- **`seed.py`** writes `Invitation` and `Project` rows directly (no emails, no rate limits, by
  design). Contract 4 ignores those two imports, with the reason written next to each.
- **Contracts shown to fail.** A scratch commit on a detached HEAD (`6e98d77`, never pushed,
  dropped) added one bad import per contract: the kernel importing `audit`, identity importing
  organizations, projects importing plants, the API importing each module's internals, and
  `aiplc_ladder` importing `fastapi`. Result: "Contracts: 0 kept, 10 broken".
- **Old paths in accepted ADRs.** ADR-0014 (`aiplc_core.db`) and ADR-0015 (`aiplc_core.jobs`)
  still name the old paths. Accepted ADRs are not edited; ADR-0017 records the move.

**Candidates** (noticed while moving code, deliberately not fixed here):
- `test_migrations.py` fails when run on its own: it builds the expected tables from
  `Base.metadata` without importing the models. It fails the same way at the baseline commit.
- The toolchain router keeps its own settings dependency (`app.state.settings`) instead of the
  kernel's `SettingsDep`, so `app.state.settings` stays.
- Logger names still carry the old locations (`aiplc.api.services` for the kernel,
  `aiplc.api.toolchain`), so log output is unchanged. Rename them in a change that says so.
- `aiplc_simulator.registry` reads `AIPLC_PLANTS_DIR` from the environment itself. This is not
  `Settings`, but configuration the plants module could pass in.
- The plants table maps simulator errors only, because that is all the plants API raises today.
  When B4's `runs` module drives the simulator, `PlcError`s raised through it need the toolchain
  table too.
- The engines' integration tests still import `aiplc_core` (`Settings`, `reference_toolchain`) to
  read `.env`. They are workspace tests, not engine code; contract 5 covers the engine packages.

---

# B4 — Run Orchestration & Sandbox

**Status:** COMPLETE (18 Dec, on `feature/b4-run-orchestration`) · **Gating ADRs:** 0007, 0010, 0015 (accepted in B3), 0016 (accepted 18 Dec), 0017 (restructure merged, PR #10), 0018 (accepted 18 Dec: the `usage` module) · **Frontend pair:** F4 · **Target window:** 26 Jan – 3 Feb

**Backend module (ADR-0017):** creates `aiplc_core.modules.runs`, the first module allowed to use `projects`, `plants` and `toolchain` together.
It also creates `aiplc_core.modules.usage` (limits and counters; ADR-0018), which `runs` calls; `usage` depends only on `audit` and the kernel.

**Carried over from the restructure:** the plants module maps simulator errors only. When `runs`
drives the simulator, `PlcError`s raised through it need the toolchain mapping as well, so no
engine error reaches the API unmapped. See the restructure's Candidates.

## Objective

Execute verification runs as queued jobs in isolated sandboxes, stream their progress live, and
store results with full provenance. This phase verifies **user-written** Structured Text without
any AI, so the pipeline is proven before the agent depends on it.

## Scope

- **Decide and record** ADR-0016 (sandbox orchestration: per-run Docker network with a runtime
  container and the simulator; trace storage: compressed in Postgres or object storage). The queue
  library was decided in B3 ([ADR-0015](../adr/0015-taskiq-redis-streams-queue.md): Taskiq,
  Redis Streams, behind `JobQueue`); the run task must check the run's state in Postgres before
  acting, and its idle timeout must exceed its time limit.
- **Sweeper:** a periodic job re-enqueues runs stuck in `queued` (ADR-0015 rule 4).
- Starting a run needs a verified email (`VerifiedUserDep`, B3).
- **Program versions:** immutable `ProgramVersion` rows (ST source, content hash, origin:
  `manual`, later `agent` and `ladder`).
- **Run lifecycle:** `queued → compiling → simulating → evaluating → passed | failed | error |
  cancelled | timed_out`, transitions enforced in the service and guarded in the database.
- **Worker:** consumes run jobs; for each run builds a sandbox, compiles (B1), runs every required
  scenario and fault case (B2), evaluates assertions and safety rules, stores trace and report,
  tears the sandbox down in a `finally` block.
- **Live events:** published to Redis pub/sub and persisted with sequence numbers; WebSocket
  endpoint with authentication and replay from the last seen sequence.
- **Report:** verification level, every assertion result with its failing window, scenarios and
  faults covered, provenance block, draft label.
- **Quotas:** per-user concurrent runs (1) and runs per day; global concurrency equals worker count.
  With ADR-0018 they live in the `usage` module and are read from `usage_limits` at check time
  (defaults from settings, overrides per user and per organisation), so staff can change them in
  B13 without a deploy. Every run records its worker, its queued, started and finished times and
  a failure category, so the B13 console reports runs without reading their content.
- **Reapers:** a scheduled job removes orphaned sandboxes and marks stale runs `error`.
- `Idempotency-Key` on run creation.

## References

[ADR-0007](../adr/0007-redis-job-queue-and-separate-worker.md) · [ADR-0010](../adr/0010-product-grade-baseline.md) ·
[Architecture §4 run lifecycle, §5 security](../architecture/overview.md) · [Index §5](./roadmap-index.md)

## Dependencies

**Depends on:** B1, B2, B3. **Depended on by:** B5 onward; F4.

## Modules and services

`packages/core`: `ProgramService`, `RunService` (state machine), `ReportService`, `QuotaService`
(in `usage` with ADR-0018), `EventPublisher`. `apps/worker`: `RunExecutor`, `SandboxManager`, `Reaper`. `apps/api`: `programs`,
`runs` routers, `runs/events` WebSocket.

## API work

**Contracts published as `runs.v1` and `run-events.v1` — consumed by F4.**

| Endpoint                                    | Purpose                                                            |
| ------------------------------------------- | ------------------------------------------------------------------ |
| `POST /v1/projects/{project_id}/programs`   | Save a program version (ST source)                                 |
| `GET /v1/projects/{project_id}/programs`    | List versions                                                      |
| `GET /v1/programs/{program_id}`             | Get a version                                                      |
| `POST /v1/runs`                             | Start a run (`program_id`, `plant_id`, `mode: manual`); 202; `Idempotency-Key` |
| `GET /v1/runs/{run_id}`                     | Run status, stage, timing, outcome                                 |
| `GET /v1/projects/{project_id}/runs`        | Run history (paginated)                                            |
| `POST /v1/runs/{run_id}/cancel`             | Cancel a queued or running run                                     |
| `GET /v1/runs/{run_id}/trace`               | Trace (`trace.v1`)                                                 |
| `GET /v1/runs/{run_id}/report`              | Verification report                                                |
| `WS /v1/runs/{run_id}/events`               | Live events with replay (`run-events.v1`)                          |
| `GET /v1/me/usage`                          | Runs used and remaining today                                      |

`run-events.v1` event types: `stage_changed`, `log`, `io_sample` (decimated live I/O),
`scenario_started`, `assertion_result`, `completed`, `error`; every event has `seq` and `ts`.

## Database work

Tables `program_versions`, `runs`, `run_events`, `run_traces`, `assertion_results`,
`usage_counters` and `usage_limits` (the last two owned by `usage` with ADR-0018); check constraint on run status; completed runs are immutable (database trigger
rejects updates other than archival).

## Background jobs and workers

- `execute_run` (one per run, timeout per run).
- `reap_sandboxes` every minute: orphaned containers and networks.
- `expire_stale_runs` every minute: runs stuck beyond their timeout become `error`.

## Security and authorization work

- Only the worker host has Docker access; the API never does.
- Sandbox: internal network with no egress, CPU/memory/PID limits, read-only filesystems, non-root,
  per-run credentials, hard wall-clock limit.
- WebSocket authenticated on connect; a user can only subscribe to their organisation's runs.
- Quotas and rate limits; idempotent run creation.

## Verification-integrity considerations

This phase carries most of index §5. In particular:

- `passed` only when every assertion and safety rule passes on every required scenario and fault.
- Cancel, timeout, crash or sandbox failure can only end in `cancelled`, `timed_out` or `error`.
- Reports are built from stored evaluator results; the live stream is presentation only.
- Provenance is written at run creation and completed at the end; nothing in it is user-editable.

## Testing requirements

| Level       | Requirement                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------ |
| Unit        | State machine (every allowed and forbidden transition); report builder; quota rules                         |
| Integration | Golden program passes and known-bad fails through the API; cancel mid-run; worker killed mid-run → `error` and sandbox reaped; WebSocket replay after reconnect; idempotent duplicate submit |
| Security    | Sandbox has no egress; cross-tenant run read, cancel and subscribe all refused                               |
| Load        | Five queued runs with one worker complete in order without leaking containers                               |
| Contract    | `runs.v1`, `run-events.v1`                                                                                    |

## Frontend dependencies

**F4 consumes** `runs.v1` and `run-events.v1`.

## Integration dependencies

Docker on the worker host; Redis; B1 images; B2 reference plants.

## Definition of Done

1. [x] ADR-0016 written and accepted (ADR-0015 accepted in B3).
2. [x] Program versions immutable and content-hashed.
3. [x] Runs execute in sandboxes through the queue with the lifecycle enforced.
4. [x] Live events stream over WebSocket with replay; final view equals stored report.
5. [x] Reports include assertions, failing windows, scenarios, faults, provenance and the draft label.
6. [x] Quotas, idempotency, cancel and reapers work.
7. [x] Every index §5 row marked P4 passes in CI (new `runs-integration` job; see the table below).
8. [x] Seed data: a demo project with a passed and a failed run (queued by the seed, executed for
   real by the run worker; see below).

## Implementation notes (2026-12-18)

- **Decisions taken with the developer (18 Dec), recorded in
  [ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md).** One sandbox pair per run: a trusted
  driver container (`aiplc/sandbox`: plant simulator and runtime adapter) with `--network none`,
  and the untrusted pinned OpenPLC runtime joining its network namespace, so Modbus and REST go
  over loopback and Modbus parsing is the one exposed surface. Traces in Postgres (gzip, SHA-256
  of the canonical JSON checked on every read, immutable by trigger), for integrity rather than
  hardware. Runs on their own stream (`aiplc:runs`) and their own run-worker process, the only
  one with the Docker socket.
- **Feasibility first (step 2.1, [spike](../spikes/b4-run-sandbox.md)).** The upstream runtime runs
  non-root (uid 10001) with a read-only root filesystem: its start script needs root only to
  check the plugin virtual environments, which are already in the image, so the sandbox runs the
  script's last command itself after copying `/workdir` (without `venvs/`) to a tmpfs. Three
  tmpfs mounts (`/sandbox` with `exec`, `/run`, `/tmp`). No rule was relaxed.
- **Contracts.** [`runs.v1`](../specs/runs.md), [`run-events.v1`](../specs/run-events.md) and the
  internal [sandbox protocol](../specs/sandbox-protocol.md), with JSON Schemas and positive and
  negative examples; `api-conventions.md` §4 covers `Idempotency-Key` and §8 the WebSocket;
  `runs.md` §5 gives `429 rate_limited` its quota `details` (`concurrent_runs`, `daily_runs`). The lifecycle text in `runs.md` §3 now names
  `compiling → failed` (`compile_error`) and the stored-results rule the database enforces.
  OpenAPI and `@aiplc/ts-contracts` are regenerated.
- **Modules (ADR-0017, ADR-0018).** `aiplc_core.modules.usage` (limits with user and organisation
  overrides read at check time, `set_limit`, atomic per-day counters; depends only on the kernel
  and `audit`) and `aiplc_core.modules.runs` (program versions, runs, events, reports, traces,
  the sandbox manager, the executor, maintenance, the API and the WebSocket). The kernel gained
  `idempotency.py` (generic, keyed by scope, user and key, 24 h) and the run queue. Import-linter
  now has 13 contracts, all kept: `runs` is the top layer, `usage` may import only `audit`, and
  both have private contracts.
- **Database (migration `0002`, reversible).** `program_versions`, `runs` (with its `plan`, the
  scenarios fixed at creation), `run_events`, `run_scenarios`, `assertion_results`, `run_traces`,
  `usage_limits`, `usage_counters`, `idempotency_records`. Triggers: program versions, scenarios,
  assertion results, events and traces are immutable; `runs_guard` allows only the lifecycle's
  transitions, freezes finished runs (except `created_by_user_id`), and refuses `passed`, or
  `failed` / `assertions_failed`, unless every planned scenario and its trace are stored, with
  every scenario passed for `passed` and at least one failed for `failed`. A CHECK ties
  `failure_category` to the status.
- **Worker.** `python -m aiplc_worker runs` (`make run-worker`; `make worker` starts both
  workers): one run per process, no prefetch, the stream's idle timeout derived from the time
  limit cap plus 300 s, and the worker refuses to start otherwise. The executor claims the run
  with a conditional update (or acknowledges and drops the message), compiles in the existing
  compiler container, starts the pair, re-judges every trace with the same evaluator and ends the
  run `error` / `trace_invalid` on any disagreement, writes scenarios, results, traces, outcome
  and provenance in one transaction, always tears the pair down, and only then acknowledges.
  A heartbeat every 15 s; on SIGTERM the current run gets the grace period, then ends `error`
  (`worker_shutdown`). Maintenance every minute: re-enqueue runs queued for more than 10 minutes,
  expire runs whose worker stopped beating (`worker_lost`), remove labelled containers whose run
  has finished or belongs to an earlier attempt, delete expired idempotency keys.
- **Live events.** Stored first, then published on `run:{id}:events`; sequence numbers come from
  `runs.last_event_seq`. The WebSocket checks the Origin, the session and the organisation
  (closing `4403`, `4401`, `4422`, `4404` after an `error` frame), subscribes before replaying
  from `after_seq`, de-duplicates and fills gaps from the database, and closes `1000` after
  `completed`. `io_sample` chunks are decimated to at most 10 Hz and sent every 500 ms.
- **Measurements (cloud session; the laptop figures are still to be recorded, index §9 P4).**
  Pair ready in 2.0–3.2 s, runtime reset about 3.8 s per scenario, teardown 0.1 s, runtime about
  115 MiB and 17 PIDs. A full run through the API, the real compiler and the pair takes about
  63 s for the motor plant (3 scenarios) and 101 s for the tank plant, so a run's wall-clock
  time is the scenarios' real time plus about 3–4 s per scenario.
- **Seed (DoD 8).** `make seed` creates "Motor start/stop" with the golden and the "no latch"
  programs and queues a run of each through `RunService`; it writes no outcome. The run worker
  executed them in this session: golden `passed`, known-bad `failed` / `assertions_failed`, about
  62 s each, no container left. So both can wait together the seed raises the demo user's
  concurrent-run limit to 2 (a `usage_limits` override with its reason).

### P4 rows and where they are tested

| Index §5 row | Tests |
| --- | --- |
| Known-bad never passes, Golden always passes | `runs/integration/test_real_pair.py`: all 12 reference programs (2 goldens, 10 known-bads) through the API, the real compiler and the real pair, each naming its `fails` assertion (16.5 min); in-process `test_execution.py` |
| Safety rules are fixed, E-stop | Every scenario of every real run reports exactly the plant's fixed safety rules (`rules_for`); `estop-ignored` and `restart-after-estop` fail on the real pair; no route edits an outcome (`test_runs_api.py`) |
| Provenance, Draft label | Asserted on every real report: program hash, plant version, seed, compiler, runtime image, sandbox image with its id, worker version, trace hashes, draft label |
| Determinism | `test_execution.py` (repeat run, same results); B2's real-runtime repeat suite |
| No false pass on failure | Real cancel and time limit (`test_real_pair.py`); a run worker killed mid-run as a process (`test_workers.py`); lying sandbox, corrupted trace, illegal endings and database guards (`test_lifecycle.py`) |
| Duplicate submission | Idempotency, including two concurrent requests (`test_runs_api.py`); a duplicated queue message runs once (`test_workers.py`, `test_lifecycle.py`) |
| Sandbox isolation | `test_the_runtime_is_isolated`: from inside both containers of two pairs side by side: uid 10001, only `lo`, no capabilities, `no_new_privs`, read-only root, no DNS, no egress, the Docker host unreachable |
| Tenant isolation | Cross-tenant read, cancel, trace, report and WebSocket refused (`test_runs_api.py`, `test_events_ws.py`, `test_security.py`) |
| Live/replay consistency | `test_events_ws.py`: replay then close, reconnect mid-run, final live view equals the report |

Also covered: five queued runs on one worker complete in order, each once, with no container
left; an email is delivered while a run executes (both workers as processes).

### Deviations

- **Engine changes for the sandbox (contract 5 kept):** `RunnerConfig.plant_port` (a fixed
  loopback port), `ScenarioRunner.run(on_sample=...)` and `SimulationEngine.last_sample()` for the
  live view, a runtime reset before every scenario, `Plant.document` (so the driver re-checks the
  plant against the same version hash), `canonical_json` / `canonical_sha256` in `trace.py`. The
  runner's shared test doubles moved into `packages/simulator/tests/conftest.py` for the driver
  tests.
- **Composition:** `create_app(settings, *, queue, run_queue)` and
  `register_jobs(queue, run_queue, *, settings)`; tests pass in-memory queues for both.
- `.gitignore` had `runs/`, which ignored the new module; it is now `/runs/`.
- **CI:** a known-bad run verifies every scenario of its plant, not only its named one, so the
  real-pair suite takes about 25 minutes. It runs in its own job, `runs-integration`
  (`make integration-runs`), in parallel with the PLC toolchain job, whose `make integration`
  now leaves it out.
- **Seed:** runs are queued, not inserted; they need the run worker to finish (see above).

### Candidate / Deferred

- **taskiq-redis reclaims a crashed consumer's messages only after a read that returned a new
  message** (`RedisStreamBroker.listen`, 1.2.4). On an idle stream a dead worker's message stays
  pending until other traffic arrives. Runs are safe: maintenance ends the run, and the reclaimed
  copy is dropped (tested). **Resolved locally in B12.** The broker in `kernel/jobs.py` now
  advances an `XAUTOCLAIM` cursor even on empty reads. A Redis regression covers idle recovery.
- Laptop measurements of pair start-up, reset and memory (index §9 P4 risk).
- Faster-than-real-time simulation; parallel scenarios in one run.
- Rootless Docker or a Docker socket proxy for the run worker; multi-host workers (B12).
- Object-storage `TraceStore` behind the same interface (cost at scale).
- The run-intake switch and limits UI (B13).
- Still open from the restructure: logger names, `test_migrations.py` run alone, plants and
  toolchain error mapping when `runs` drives the engines (runs maps engine failures to run
  failure categories, never to API errors, so nothing reaches the API unmapped).

## Post-completion gap closure (2026-12-18, from F4)

Done on `feature/f4-run-workspace` because F4's result needs it (AGENTS.md Part 4); spec first,
then code, tests on both sides. Recorded also in F4's Implementation notes.

- **Program drafts (`runs.v1` §1a, decided with Haneef at the start of F4).** One draft per user
  and project, private to its user, never run, approved or exported. `GET`, `PUT` (with
  `revision`; a stale revision is `409 conflict` with the stored draft in `details`) and `DELETE`
  on `/v1/projects/{project_id}/program-draft`; the check and the write are one statement
  (`UPDATE … WHERE revision = :seen`, or `INSERT … ON CONFLICT DO NOTHING` for the first save).
  64 KiB like versions, an empty source allowed, the base version checked to be the project's,
  archived projects read-only, 120 writes per user per minute. Table `program_drafts` (migration
  `0003`, reversible) with cascades from organisation, project and user. A new organisations hook,
  `MembershipEndedHook` (`organizations/hooks.py`, ADR-0017 rule 7), is called inside the
  transaction that removes a member, and the composition root wires it to
  `runs.delete_member_drafts`. Import-linter: 13 contracts kept. `413` gained an OpenAPI
  description in the kernel. ADR-0018: drafts are program content; staff never read them.
- **Live signal header (`run-events.v1` §4).** `scenario_started.signals[]` now carries `source`,
  `iec_location`, `unit`, `faulted` and `actual_signal`. The run worker builds them with
  `aiplc_simulator.engine.signal_header`, the engine that writes the stored trace, and ends the run
  `error` / `trace_invalid` if the driver's announced list differs. The sandbox protocol and image
  are unchanged.
- **`POST /v1/runs` documents its `202` body** as `RunOut` (`response_model`); it was untyped in
  OpenAPI because the route returns `Any` for idempotent replays. No behaviour change.
- **Contracts.** OpenAPI and `@aiplc/ts-contracts` regenerated; the generator now also writes
  `src/run-events.d.ts` from `schemas/run-event.schema.json` (`json-schema-to-typescript`, pinned)
  under the same drift check.
- **Tests.** `test_drafts_api.py` (revisions, the stale copy, two concurrent writes with exactly one
  winner, limits, archived, privacy between members and organisations, removal on leave and on
  removal, rate limit); `test_signal_header.py` (the header equals all 8 committed reference traces);
  `test_events_ws.py` (the live header equals each stored trace's header; every frame validates
  against the schema); `test_lifecycle.py` (a renamed signal ends `trace_invalid`). New schema
  examples for `scenario_started`.

## Exit criteria

- F4 runs real verifications from the browser.
- B5 can create runs programmatically through `RunService`.

## Deferred items

- Faster-than-real-time simulation. Multi-worker hosting (B12).

## Post-completion fix (2026-12-22, cold compiler)

CI on `main` failed after F4 merged: the first compile of the `runs-integration` job passed the 10 s
limit on a fresh runner, and the other 17 tests passed. The same can happen to the first run after a
deploy.

- `CompilerService.warm_up()` compiles a small program with its own 60 s limit. The run worker calls
  it at startup, before Taskiq takes a run; a failure is logged and the worker starts anyway. The
  integration suites that compile call it too.
- A compile timeout in a run keeps `error` / `internal` and gets its own message. The compile limit
  is unchanged.

## Post-completion addition (2026-12-22, from F6): internal values of a ladder run

For display only ([`internal-values.v1`](../specs/internal-values.md), ADR-0019): no verdict reads them, and
every failure is logged while the run goes on.

- Sandbox protocol: `job.watch` and the `internals` message; image `aiplc/sandbox:0.4.0` (adds
  `websockets`). `RunExecutor` builds the watch list from the ladder and the compiler's debug map, checks every
  chunk again and stores the record after the trace, in a savepoint.
- `GET /v1/runs/{id}/internal-values`, event `internal_sample`, table `run_internal_values` (migration
  `0007`, reversible, immutable rows).
- Retention joins the traces' in B12.

---

# B5 — AI Agent: I/O Spec & Verify-and-Fix Loop

**Status:** PARTIAL (the live-provider tank test is open) · **Gating ADRs:** 0006, 0008 (accepted for level 1), 0012, 0018 (accepted 18 Dec: the `usage` module) · **Frontend pair:** F5 · **Target window:** 5–14 Feb

**Backend module (ADR-0017):** creates `aiplc_core.modules.agent`, wrapping the `aiplc_agent` engine.
With ADR-0018 it also extends `aiplc_core.modules.usage` with the ledger, the global budget and
the AI pause switch.

## Objective

Turn a plain-English process description into a confirmed I/O specification, then into a
verified program through the bounded generate–compile–verify–repair loop, with either AI provider.

## Scope

- **Specs first:** `docs/specs/io-spec.md` + `schemas/io-spec.schema.json` (inputs, outputs,
  timers, sequence steps, interlocks, assumptions, open questions) and `docs/specs/agent-tools.md`.
- **Provider adapters:** Anthropic and OpenAI SDKs behind one interface (messages, tool calls,
  streaming, usage); retries with backoff; model per task from settings.
- **Tool registry:** `get_scenario`, `compile_program`, `run_simulation`, `inject_fault`,
  `check_assertions`, each a Python function with a Pydantic input model.
- **Spec stage:** conversation that asks clarifying questions and produces a draft spec (cheaper
  model); user edits; confirmation locks an immutable spec version.
- **Loop controller:** fixed stages (generate → compile → verify → repair), round cap 5, model
  works inside a stage, controller decides outcomes; each round stores its program version.
- **Prompt assembly:** versioned prompts in `packages/agent/prompts/` (ST style guide, I/O map,
  two or three worked examples, safety rules).
- **Verification level 1** (ADR-0008): when no plant is chosen, generate a test bench from the
  confirmed spec (scripted input sequences) and verify spec-derived assertions plus safety rules.
- **Cost control:** usage ledger per call (tokens, cost); per-user monthly and global budget
  checked before every model call; run ends cleanly when exceeded. With ADR-0018 the ledger,
  the budget and an AI pause switch live in the `usage` module: every ledger entry carries
  `organization_id`, `user_id`, the run or spec conversation id, provider, model, tokens and
  cost; the global budget and the switch are stored data (settings give the starting values),
  so staff change them in B13 at run time. A paused switch ends agent runs the same clean way as
  an exhausted budget.
- **Explanation:** plain-English summary of the final program.
- **Baseline mode:** single-shot generation without the loop, for the benchmark (flag, not exposed
  in the UI).

## References

[ADR-0006](../adr/0006-own-agent-loop-over-provider-sdks.md) · [ADR-0008](../adr/0008-verification-levels-for-general-processes.md) ·
[ADR-0012](../adr/0012-ai-provider-chosen-by-benchmark.md) · [Architecture §3 tools](../architecture/overview.md)

## Dependencies

**Depends on:** B4. **Depended on by:** B6, B7, B10, B11; F5.

## Modules and services

`packages/agent`: `providers/anthropic.py`, `providers/openai.py`, `ToolRegistry`, `tools/*`,
`SpecConversationService`, `LoopController`, `PromptBuilder`, `BudgetGuard` and `UsageLedger`
(in `usage` with ADR-0018),
`TestBenchGenerator` (level 1). `apps/worker`: `AgentRunExecutor`.

## API work

**Contracts published as `io-spec.v1` and `agent.v1`, and `runs.v1` extended — consumed by F5.**

| Endpoint                                        | Purpose                                                              |
| ----------------------------------------------- | -------------------------------------------------------------------- |
| `POST /v1/projects/{project_id}/spec/messages`  | Send a message; streamed reply (SSE) with questions or a draft spec  |
| `GET /v1/projects/{project_id}/spec`            | Current draft, conversation and confirmed versions                   |
| `PATCH /v1/projects/{project_id}/spec`          | Edit the draft spec                                                  |
| `POST /v1/projects/{project_id}/spec/confirm`   | Lock a spec version                                                  |
| `POST /v1/runs` (`mode: agent`)                 | Start an agent run from a confirmed spec, with or without a plant    |
| `GET /v1/runs/{run_id}/rounds`                  | Rounds: program version, compile result, failing assertions          |
| `GET /v1/runs/{run_id}/explanation`             | Plain-English explanation of the final program                       |
| `GET /v1/runs/{run_id}/agent-log`               | Owner-only: model and tool-call log (redacted), tokens, cost         |

`run-events.v1` gains `round_started`, `tool_call`, `tool_result`, `program_updated`.

## Database work

Tables `spec_conversations`, `spec_messages`, `io_specs` (versions, immutable once confirmed),
`run_rounds`, `agent_log_entries`, `usage_ledger` (owned by `usage` with ADR-0018); runs gain `mode`, `spec_version_id`,
`verification_level`.

## Background jobs and workers

`execute_agent_run` on the same queue; spec conversation replies stream from the API (short,
cheap calls) with a strict token limit.

## Security and authorization work

- User descriptions are data, never instructions to tools; tool arguments validated against their
  schemas; only registered tools are callable.
- No tool can read or change safety rules or assertions.
- API keys only server-side; logs redact secrets and truncate large payloads.
- Budget and rate limits per user; conversation length limits.

## Verification-integrity considerations

- The controller, not the model, sets the outcome (index §5 "Agent cannot declare success").
- Runs pin their confirmed spec version.
- Every round's program version is stored, so the report shows what changed and why.
- Reports state the verification level achieved.

## Testing requirements

| Level       | Requirement                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| Unit        | Adapters against recorded fixtures for both providers; tool schema conversion; budget guard; prompt builder         |
| Integration | Loop with a scripted fake model: first-try pass, compile error then fix, assertion failure then fix, round cap, budget exhausted, provider error and retry; level-1 run without a plant |
| Security    | Injection description cannot alter safety rules; malformed tool arguments rejected; no key in logs                  |
| Live smoke  | Optional, behind an environment flag, never in CI: one real run per provider                                        |
| Contract    | `io-spec.v1`, `agent.v1`                                                                                            |

## Frontend dependencies

**F5 consumes** `io-spec.v1`, `agent.v1` and the agent events in `run-events.v1`.

## Integration dependencies

API keys for development (Haneef); budget caps configured before first use.

## Definition of Done

1. [x] ADR-0008 accepted (level 1 at least).
2. [x] `io-spec.md`, `agent-tools.md` and the schema written and reviewed.
3. [x] Both provider adapters pass the same fixture suite; switching is a setting.
4. [x] Spec conversation, editing and confirmation work; confirmed specs are immutable.
5. [ ] Agent runs pass on the tank plant (fake model passed in CI, recorded live-provider smoke run deferred).
6. [x] Level-1 verification works for a process with no plant.
7. [x] Budget caps stop runs cleanly; usage ledger is accurate.
8. [x] Every index §5 row marked P5 passes in CI.

## Exit criteria

- F5 runs the full describe-to-verified flow.
- B7's benchmark can drive the loop and the baseline mode.

## Implementation notes (2026-12-21)

At the developer's request, B5 preparation started before F4 was complete so API contract
work could proceed in parallel with the run workspace. The starting point was
`feature/f4-run-workspace` at `ec722f7`. ADR-0008 level 1 was approved on 21 Dec.

The first implementation step was to specify `io-spec.v1`, `agent.v1` and the agent
extensions to `runs.v1` and `run-events.v1` in commit `3202237`.
OpenAPI and the TypeScript client were regenerated. On the F4 side
the live reducer preserves event order and clears earlier evidence at each new round.

- The API supports conversation, draft editing and confirmation. A revision check
  prevents a slow provider response from overwriting newer edits. Replies are buffered
  until validated, then delivered as SSE deltas. A run pins the confirmed version.
- The agent module follows runs in the module graph. It supplies candidates through
  `AgentHooks` on the existing `runs.execute` queue. The worker owns compilation,
  trace checks and verdicts. Each round has a program version, diagnostics and failed
  checks. At the cap the worker retains the best attempt and its evidence.
- Level 1 uses scripted inputs without physics and adds an emergency-stop exercise.
  Reference runs require matching I/O and interlocks. Both use the fixed safety rules.
- The usage module serializes monthly reservations for every call and retry. Unknown
  charges stay reserved. Input and output rates support separate conversation pricing
  and round up to whole microdollars per call. Only the run creator, while still a
  member, may read the redacted log.
- Local fixtures cover both SDKs, version pinning, stale updates, cross-tenant access,
  failed attempts and repair, cap selection, pause, cancellation and budget stops.
  The scripted tank uses the reference program and measures orchestration only.
  Paid smoke tests remain opt-in outside CI and require credentials and budget caps.

### Local verification on 21 Dec

The conveyor fixture and generation prompt now declare `CONFIGURATION Config0`,
which the OpenPLC packager requires. All four project spec routes are covered by the
cross-tenant security sweep. The serial rerun passed all 15 selected API tests,
including both repair paths and the corrupted-trace check. The isolated editor
suite passed all 53 tests.

Both Docker integration tests passed using scripted responses and the pinned
OpenPLC v4.4.1 simulator. Level 1 passed normal operation and emergency stop.
The tank passed normal operation, a stuck high switch, sensor failure and
emergency stop during filling. Three scheduled faults had three verified results.
The test host needed longer container startup timeouts. Safety deadlines were unchanged.

The original full check had four Python test failures. All four passed on the
targeted rerun.

### Integration with finished F4 (22 Dec)

Merged `origin/main` at `b7794dd`, including F4 at `ca8a24a`. The web app handles
null programs in the report, dock, history, program tab and phone views. It avoids
empty program requests and only selects registered plants for manual runs. A
`spec-bench` report opens without a plant view. Each agent round starts with fresh
progress and trace state, including after a drawing error. The log and sequence
continue across rounds. Manual reconnects retain stored progress. The API and
generated contracts did not change in this integration.

### Backend review fixes (22 Dec)

- The generated contract for spec messages distinguishes the 200 event stream from
  HTTP errors using the JSON error envelope. Each SSE data field carries a typed
  `Event`. A failed reply leaves the draft revision unchanged.
- The Level 1 bench reserves one of its 16 slots per E-stop before saving a draft.
  Generated exercises take unused IDs in input order. The original scenario IDs
  and process assertion scopes stay intact.
- An authenticated reconnect at or past a terminal run's final sequence closes
  with 1000 and no repeated events. A caught-up active run still follows live events.

The focused suite passed 61 tests. Both scripted B5 cases passed against the
Docker sandbox. OpenAPI and TypeScript freshness checks passed. `make check`
passed lint, formatting, type checks and 633 Python tests. The web suite had
738 passes, two gated health checks and one timeout in `raw-colour-lint.test.ts`.
All nine tests in that file passed alone. The full web retries still timed out
on the first ESLint call. No live provider was used.

### Contract sign-off (22 Dec)

Accepted [io-spec.v1](../specs/io-spec.md), its [schema](../../schemas/io-spec.schema.json),
[agent.v1](../specs/agent-tools.md) and the agent extensions to [runs.v1](../specs/runs.md)
and [run-events.v1](../specs/run-events.md) at `e4b6a7e`. This covers Level 1
scripted inputs and the existing reference plant path. ADR-0008 Level 2 remains proposed.

The draft, state and confirmed version in OpenAPI match the I/O schema. The generated
TypeScript client is current. Fixtures verified JSON errors before streaming, typed
events on success, confirmation failures and E-stop capacity. A manual run, report
and events validated against F4. Two-round replays covered a successful repair and a
capped run that retained the first attempt. Reconnects returned the expected suffix
and closed normally at the terminal cursor.

The focused suite passed all 70 tests. The three additional replay checks passed.
Alembic found no migration drift in the test database.

### CI and deferred tank smoke test (22 Dec)

[PR #16](https://github.com/haneefojay/AI-PLC/pull/16) merged at `eb9cc3e`.
[CI run #64](https://github.com/haneefojay/AI-PLC/actions/runs/51064550083)
passed all six jobs on `016f6d5`, including the P5 checks and both scripted
sandbox cases. CI deliberately skipped the paid tank test.

The developer deferred the recorded live-provider tank test until further notice.
Keep item 5 open. F5 and subsequent work that uses fixtures may proceed.
Resume the test only on explicit instruction with an approved spending limit.
Record the model, usage, cost and tank verdict before closing the item.

### Added for F5 (22 Dec)

Built on `feature/f5-agent-workspace`, contracts first ([io-spec.md](../specs/io-spec.md),
[agent-tools.md](../specs/agent-tools.md)):

- Optional `plant_id` on `POST …/spec/messages` and `PATCH …/spec`, stored on the conversation and the
  confirmed version (migration `0005`). The server writes the plant's I/O and interlocks into the
  draft whatever the model returns.
- Typed `compile` and `failures` with the rule's text on `/rounds`; `created_at` on messages and
  versions; `GET …/spec/versions/{id}/bench` gives the level 1 bench as a plant document.
- The scripted model (`AIPLC_AI_FAKE`, never in production) follows the chosen plant, starts with a
  known-bad program when the description says "first attempt fails", and is charged at the
  configured prices, so repair and budget stops go through the real loop and ledger.

### Changed by B6 (22 Dec)

- **The deferred tank check would have failed before generating anything.** The adapter forced the tool
  call, and current Anthropic models refuse that with a 400. They also always think, and the thinking
  counts as output, so 6,000 tokens and 60 s were too low. Fixed in B6: the model chooses the tool, only
  exactly one complete call is accepted, and the limits are settings (`AIPLC_AI_MAX_OUTPUT_TOKENS`
  16,000, `AIPLC_AI_SPEC_MAX_OUTPUT_TOKENS` 8,000, `AIPLC_AI_TIMEOUT_SECONDS` 300). The fix is checked
  against mocked SDKs only; the live check below is what proves it.
- The agent writes ladders, not ST. `test_live_tank` became `test_live_generation` in
  `test_live_agent.py`: motor, tank and a four-step batch mixer under one spending limit. **Item 5 stays
  open** and is closed by the same live check as B6 item 5 (deferred 23 Dec; it does not block B7).
- A draft whose tag is a reserved word of the PLC language is refused: no program could declare it.

## Deferred items

- Fine-tuning (ADR-0012: not planned). Ladder output (B6).

---

# B6 — Ladder Model & Compiler

**Status:** PARTIAL (closed 22 Dec with item 5 open) · **Gating ADRs:** 0005 (accepted 22 Dec) · **Frontend pair:** F6 · **Target window:** 16–21 Feb

## Objective

Make the ladder model the agent's generation target and compile it deterministically to
Structured Text, so ladder and ST can never disagree.

## Scope

- **Specs first:** `docs/specs/ladder-model.md` + `schemas/ladder.schema.json`: rungs as trees of
  series and parallel branches; NO/NC contacts; normal, set and reset coils; TON/TOF/TP timers;
  CTU/CTD counters; comparisons; ST blocks; rung comments; tag references resolved against the I/O
  spec; naming rules.
- Pydantic models, validator (tags exist, types match, no dangling branches).
- **Compiler** ladder → ST, pure and deterministic, readable output with rung comments.
- **Agent:** `render_ladder` tool; prompts switched to emit the ladder model; ST-only programs
  still supported (shown as an ST block).
- **Light editing:** compile an edited ladder model to ST and save as a new program version.

## References

[ADR-0005](../adr/0005-ladder-model-as-generation-target.md) · IEC 61131-3 Ladder Diagram conventions · [Glossary](../glossary.md)

## Dependencies

**Depends on:** B5. **Depended on by:** B7, B8; F6.

## Modules and services

`packages/ladder`: `models`, `validator`, `compiler`. `packages/agent`: `tools/render_ladder.py`,
prompt updates.

## API work

**Contract published as `ladder.v1` — consumed by F6.**

| Endpoint                                          | Purpose                                             |
| ------------------------------------------------- | --------------------------------------------------- |
| `GET /v1/programs/{program_id}/ladder`            | Ladder model of a program version                   |
| `POST /v1/ladder/validate`                        | Validate a ladder model against a spec              |
| `POST /v1/ladder/compile`                         | Compile a ladder model to ST (preview)              |
| `POST /v1/projects/{project_id}/programs` (`source_kind: ladder`) | Save an edited ladder model as a new version |

## Database work

`program_versions` gains `source_kind` and `ladder_model` (JSONB); generated ST stored alongside.

## Background jobs and workers

None new.

## Security and authorization work

Ladder models from users and the model are untrusted input: size limits, depth limits, schema
validation before compilation.

## Verification-integrity considerations

- Ladder and ST come from one model; the compiler is our code, so they cannot disagree.
- A ladder program and its compiled ST produce identical traces on every reference plant.

## Testing requirements

| Level       | Requirement                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------------- |
| Unit        | Exact ST output for every element and nesting case; validator negative cases                   |
| Property    | Random valid models (Hypothesis) always compile to ST that STruC++ accepts; output deterministic |
| Integration | Agent emits ladder for the tank plant and passes; equivalence of ladder and ST traces          |
| Contract    | `ladder.v1`, ladder schema examples                                                             |

## Frontend dependencies

**F6 consumes** `ladder.v1`.

## Integration dependencies

B5's loop and B2's reference plants.

## Definition of Done

1. [x] ADR-0005 accepted.
2. [x] Ladder spec and schema written. The developer reviews them in the pull request.
3. [x] Compiler covers every element in the schema with exact-output tests.
4. [x] Property tests pass; compiled ST always compiles.
5. [ ] **Open: the live check.** Agent generates ladder models that pass on the motor and tank plants.
       Passes with the scripted model. A real model has not been tried. The check also covers the
       four-step batch mixer. **Deferred by the developer on 23 Dec** (no budget now), so it no longer
       blocks B7. It runs together with B5 item 5, only once the developer approves a spending limit, and
       before B7's benchmark run.
6. [x] `ladder.v1` published.

## Exit criteria

- F6 renders real generated ladder models.
- Generation quality for step-bit sequences is measured in B7's benchmark.

## Implementation notes

### Built (22 Dec, `feature/b6-ladder-model`)

- **Started while B5 was still IN PROGRESS** (its paid tank check is deferred); index §13 allows it.
- `packages/ladder`: models, validator, compiler and source map; `building` (document builders) and
  `testing` (a Python interpreter of the same rules). Rules: [ladder-model.md](../specs/ladder-model.md).
- `aiplc_core.modules.ladder` (validate, compile) and program versions with `source_kind`,
  `ladder_model` and `ladder_source_map` (migration `0006`). `source_kind` (`st`, `ladder`) says how a
  program is written and `origin` (`manual`, `agent`) says who wrote it; `runs.md` had mixed them.
  Editing the ST of a ladder program saves an ST version, so no stale ladder is attached to it.
- Agent: `render_ladder`, prompt `v2.txt` (`v1.txt` kept). The model writes variables, rungs and an
  explanation; the server adds the confirmed I/O map, so an address cannot be wrong. A refused ladder
  is asked again with its problems, at most 3 extra calls per run. Repair feedback names the rung of a
  compiler message.
- Reference ladders for the motor and the tank (golden and known-bad), and a fill, heat, mix and drain
  sequence as an I/O spec with its ladder. `make seed` adds three ladder programs for F6.

### Decisions beyond the roadmap text

- **At most one timer or counter per rung**, after the conditions; other rungs read its `Q`.
- **A `move` output**, because an ST block may not drive an actuator and an INT actuator needs a way.
- **ST blocks** (ADR-0005): INT assignments only. The validator also refuses a result that could leave
  the INT range (STruC++ wraps it silently), a divisor that is not a non-zero number, and values that
  feed back into themselves.
- Comment text is escaped, not refused. Names that break the pinned compiler's native build are
  reserved along with the IEC words.

### How it was tested

- Exact ST for every element; a negative case for each validator rule; random models (Hypothesis) that
  must compile on the pinned STruC++ and behave like the interpreter.
- On the real compiler and OpenPLC the golden ladders give the committed ST programs' traces, and the
  known-bad ladders fail their named check.
- In the real sandbox the scripted agent passes the conveyor, the batch mixer, the motor and the tank,
  and repairs a failing first attempt on the conveyor and the tank.

### Fixed after the merge (23 Dec)

- The CI job "Run workspace end-to-end" failed on `main`. It gives the scripted model a small budget at
  high prices, and B6's higher output limit and longer prompt made the first call reserve more than all
  of it. The job now fixes its own output limit and uses prices that hardly depend on the prompt's
  length. No product code changed. The job needs real sandboxes, so `make check` does not run it: run
  it locally when a change touches the agent's calls or limits.

### The live check (item 5): how to run it and what it costs

Command and settings: [`packages/agent/README.md`](../../packages/agent/README.md#provider-smoke). It
refuses to start without a spending limit, prices and a key, and it was **not run** in B6.

| Model price (USD per 1M tokens, in / out) | Likely, about 6 calls | Every retry used, 24 calls |
| ----------------------------------------- | --------------------- | -------------------------- |
| 4 / 20                                    | about $1.20           | about $9                   |
| 2 / 10                                    | about $0.60           | about $4.50                |

Measured requests are 18 to 20 kB (about 6,000 tokens) for a first attempt; a repair adds the ladder and
the evidence. Output is an estimate, about 8,000 tokens a call with thinking. **A $5 limit is
suggested**: the budget guard stops the test before a call that could pass it.

### Candidate / Deferred

- Rising and falling edge contacts; analog filters in ST blocks; several blocks per rung.
- The sequence element, the first fallback if step-bit quality is poor (ADR-0005).
- A round whose ladder cannot be used ends the run as an error instead of reporting the best earlier
  attempt, as malformed output already did.
- B8: other vendors can compute INT expressions in 16 bits, STruC++ in 32. *Done in B8 (23 Dec 2026):* an exported program
  that adds, subtracts or multiplies integers says so in its header. CODESYS uses the native size of the target.

## Deferred items

- Function Block Diagram and Sequential Function Chart (product overview: Later).

## Post-completion addition (2026-12-22, from F6)

`value_names(model)` lists every value a ladder view can show; the run worker records those.

---

# B7 — Wastewater Plant & Benchmark v0

**Status:** PARTIAL (item 4 open) · **Gating ADRs:** 0008, 0012 · **Frontend pair:** F7 · **Target window:** 22–26 Feb

## Objective

Add the wastewater treatment reference plant that matches the physical rig, and measure the agent
with and without the loop on a first benchmark, so the proposal seminar shows real results.

## Scope

- **Wastewater plant** (`plants/wastewater-sbr/`): feed, aerate, settle, decant, desludge, auto
  repeat; components: three tanks, P1, P2, air pump, V1, five float switches, turbidity sensor with
  a settling model; I/O map from the design draft; control rules as assertions; faults (stuck
  `T2_HIGH`, `T1_LOW` stuck false, turbidity sensor failure, overflow, no level change); golden
  and known-bad programs; scaled cycle (10–15 min real, shorter in simulation).
- **Hardware profile draft** for the rig (tag → Mega pin), stored with the plant for B9.
- **Benchmark harness:** `docs/specs/benchmark.md`; task files (description, plant, expected
  assertions); runner CLI (agent and baseline modes, provider, model, repeats); metrics
  (first-attempt compile, final pass, rounds, time, cost, fault-case pass); results stored and
  exported as JSON/CSV; 10 tasks across the three plants.
- **`benchmark.v1`** read endpoints for published summaries.

## References

[Product overview: success criteria](../product/overview.md) · [ADR-0012](../adr/0012-ai-provider-chosen-by-benchmark.md) ·
Wastewater design draft and block diagram (hardware track)

## Dependencies

**Depends on:** B6. Its paid live check (B5 item 5 and B6 item 5) was deferred on 23 Dec and does not
block this phase. **Depended on by:** B9, B11; F7.

**Without a paid model:** items 1, 2, 3 and 5 can be finished, with the scripted model in the tests. Item 4
needs a real provider: it waits for the live check and an approved spending limit. Results of the scripted
model are never published as benchmark results. If item 4 is still open at the end, B7 closes as `PARTIAL`.

## Decisions (23 Dec 2026)

Taken by the developer before the build started. The design draft (7 Dec 2026) is the source of the tags and
the control rules.

**I/O map of the rig.** Addresses follow the draft's order.

- Inputs: `START_PB` %IX0.0 (normally open), `STOP_PB` %IX0.1 (normally closed), `ESTOP` %IX0.2 (normally
  closed), `MODE_SEL` %IX0.3 (TRUE = auto), `T1_LOW` %IX0.4, `T2_LOW` %IX0.5, `T2_HIGH` %IX0.6, `T2_OVERFLOW`
  %IX0.7, `T3_HIGH` %IX1.0, `TURBIDITY` %IW0. `T1_HIGH` does not exist: the fifth float is `T2_OVERFLOW`.
- Outputs: `P1_FEED` %QX0.0, `P2_DECANT` %QX0.1, `AIR_PUMP` %QX0.2, `SLUDGE_VALVE` %QX0.3. Indicators, not
  actuators: `LAMP_RUN` %QX0.4, `LAMP_FAULT` %QX0.5, `BUZZER` %QX0.6.
- A level tag is TRUE when the condition in its name is true. `TURBIDITY` is 0 to 1000 with raw value = NTU,
  provisional until the sensor is chosen. Mega pin numbers stay blank.

**Control rules.** Every rule in the draft becomes an assertion. The E-stop rule covers actuators, as in
[`safety-rules.md`](../specs/safety-rules.md). "Raises the alarm" means `LAMP_FAULT` and `BUZZER`. Where the
draft is silent: auto repeats the cycle, manual runs one cycle per START, every interlock stays active, P2 never
runs while `T3_HIGH` is TRUE, and settling ends below the turbidity setpoint or at the time limit.

**Turbidity rule.** Settling never ends before a minimum time. If `TURBIDITY` is already below the setpoint when
settling starts, the sensor is not trusted: the program ignores it for that cycle, settles for the full time
limit, turns on `LAMP_FAULT` and continues. This covers a sensor that fails low, which reads as clear water. The
plant has a check for the rule and a fault case for a sensor that fails low.

**Process times.** Every process time is a named value in one place. Changing one makes a new program version,
which must pass verification with those times before it can be deployed; times are never changed at deployment.
B9 carries this as a requirement, with the open question it raises.

**Benchmark tasks.** Ten tasks across the three plants, simple to hard, at least three on the wastewater plant.
Every check follows from the description, the I/O map or the fixed safety rules. Each task has one held-out
scenario that the agent never sees; its pass rate is reported separately. Tasks are frozen and versioned before
the first paid run, versions are never mixed, and tasks never appear in the agent's prompts.

**Baselines.** The ladder baseline is the agent run's own first answer, and a refused ladder counts as a failure.
Three stages are reported per task: first answer, after validator corrections, after simulation feedback. The
second baseline is one answer in plain Structured Text for the same task, I/O map and model. Failures are
reported by reason; provider errors are retried and reported separately. Every percentage carries its number of
tasks and repeats.

## Modules and services

`packages/simulator/components`: settling tank, turbidity sensor, float switch, air pump.
`benchmark/`: `runner`, `scoring`, `report`. `packages/core`: `BenchmarkService`.

## API work

**Contract published as `benchmark.v1` — consumed by F7.**

| Endpoint                                    | Purpose                                          |
| ------------------------------------------- | ------------------------------------------------ |
| `GET /v1/benchmark/summaries`               | Published benchmark summaries                    |
| `GET /v1/benchmark/summaries/{summary_id}`  | Per-task results, metrics, configuration         |

Publishing is a CLI action by the developer; there is no public write endpoint.

## Database work

Tables `benchmark_tasks`, `benchmark_runs`, `benchmark_results`, `benchmark_summaries`.

## Background jobs and workers

Benchmark runs are enqueued at low priority on the run queue; a budget cap per benchmark run.

## Security and authorization work

Benchmark endpoints are read-only and public within the app; summaries contain no user data.

## Verification-integrity considerations

Benchmark runs use the same controller, sandboxes and assertions as user runs; results record
model ids, prompt versions and seeds.

## Testing requirements

| Level       | Requirement                                                                 |
| ----------- | --------------------------------------------------------------------------- |
| Unit        | Settling and turbidity models; scoring metrics                              |
| Integration | Wastewater golden passes, known-bad fail; every fault case; benchmark runner with a fake model |
| Contract    | `benchmark.v1`                                                              |

## Frontend dependencies

**F7 consumes** `plants.v1` (wastewater) and `benchmark.v1`.

## Integration dependencies

AI budget available for benchmark runs; the wastewater design draft.

## Definition of Done

1. [x] Wastewater plant implemented; golden passes, known-bad fail, all faults covered.
2. [x] Hardware profile draft for the rig stored with the plant.
3. [x] Benchmark spec, 10 tasks and runner implemented.
4. [ ] Benchmark v0 run (agent versus baseline) on at least one provider; summary published.
       **Deferred:** it needs the live check, a key and an approved spending limit (Implementation notes).
5. [x] `benchmark.v1` published.

## Exit criteria

- F7 can present the wastewater demo and benchmark v0.

## Deferred items

- Full benchmark with both providers and repeats (B11).

## Implementation notes

### Built (23 Dec 2026, `feature/b7-wastewater-benchmark`)

- **Wastewater plant** `plants/wastewater-sbr/`: 25 checks, one or more per control rule of the draft, 10 scenarios,
  7 faults, golden ST and ladder, 19 known-bad ST programs and one known-bad ladder. The rules with their check ids and
  the I/O table are in [`hardware/wastewater-rig/`](../../hardware/wastewater-rig/README.md); the table is generated
  from `plant.yaml` and a test compares them. `profile.yaml` lists every tag with an empty Mega pin.
- **Simulator** ([`plant-format.md`](../specs/plant-format.md)): `settling_tank`, `air_pump`, `turbidity_sensor`, pumps
  and valves that move water between tanks, passive flows, float hysteresis, `active: low` on any operator input, a
  scenario's `initial` state, and the assertion forms `holds(… for:)` and `once(…)`. An unknown component type is
  refused; it used to be skipped.
- **Agent and runs** ([`agent-tools.md`](../specs/agent-tools.md), [`runs.md`](../specs/runs.md) §3, §10a, §11): prompt
  v3, a plain ST prompt, settings pinned on each run, every answer logged, `no_usable_program` apart from an outage, and
  an internal way to run a task on its own plant. Migration `0008`. `AIPLC_AI_BASELINE` is removed.
- **Benchmark** ([`benchmark.md`](../specs/benchmark.md)): `aiplc_core.modules.evaluation` with the `aiplc-benchmark`
  command, ten tasks in `benchmark/tasks/v1/`, migration `0009` and `benchmark.v1`.

### Decisions beyond the roadmap text

- **The module is `evaluation`**, on top of `agent` and `runs` in the import contract; no module may import it. The
  roadmap named `benchmark/runner`, `scoring` and `report`; `benchmark/` holds only tasks and results.
- **The endpoints need a signed-in user.** "Public within the app" is read as that.
- **"No level change"** can only be seen as an expected float that does not switch in time, because the rig has floats only.
- **The filter column is left out**: it has no I/O.
- **A run limit, a provider fault and a sandbox fault are never counted as the model's failure**; the rules are in
  `benchmark.md` §5.

### Found by the reviews

- Several tasks accepted a wrong program or could fail a correct one. Independent programs written from the
  description alone showed both; the checks, times and texts were changed until neither happened.
- The compiler accepts programs that the PLC runtime cannot build. These ended as a product error for members too, and
  would have left the benchmark's count. They now end `failed` / `compile_error` with the reason.
- The agent's and the baseline's first requests held the same data in another key order. They are now the same bytes.
- A benchmark whose worker had changed versions could never go on, and a compile error or a time limit hid other versions.

### How it was tested

- On the real compiler and OpenPLC Runtime v4: the golden wastewater program passes its 10 scenarios and each of the 19
  known-bad programs fails its named check.
- On the soft PLC: every task's passing ladder passes with 1 to 3 steps of delay, its failing ladder fails only the
  named check, and several hundred slower but correct programs per task pass. About 240 wrong programs were tried on the
  motor and fill tasks alone; every serious one fails.
- The runner over the real executor, with ladders interpreted in place of the runtime: every stage and failure reason,
  retries, dropped repeats, resume, limits, changed versions, publishing, and that nothing held out reaches a request.
- The command as a process on a real database: start, interrupt, list, show, export and every refusal.
- With Docker, on the final tasks: `make integration-tasks` (21 passed), the live browser suites, and a scripted
  benchmark from start to finish with a real run worker. That one scored 10 of 10 repeats over 40 runs in about 45
  minutes, dropped none, and `publish` refused it.
- These runs and the first CI run found three faults, all fixed: the scripted model's spec replies were charged at the
  program prices (real models were not affected), the reason for a program the PLC cannot build left out the line of
  generated code, and the live plant test expected every row of a long trace in the page at once.

### Before the paid run (item 4)

1. `make integration-tasks` passes on the final tasks (done). Run `uv run aiplc-benchmark --task-set v1 tasks --freeze` and commit the lock.
2. The live check (B6 notes, $5 suggested). Correct the table below with its real token counts.
3. Raise `AIPLC_AI_MONTHLY_BUDGET_USD` (10 by default) and run `aiplc-benchmark --task-set v1 run --max-usd <approved>`.

One repeat of the ten tasks. The ladder baseline costs nothing extra, because it is the agent's first answer.

| Model price (USD per 1M tokens, in / out) | Agent, likely (about 25 calls) | ST baseline (10 calls) | Every correction used |
| --- | --- | --- | --- |
| 4 / 20 | about $5 | about $2 | about $34 |
| 2 / 10 | about $2.50 | about $1 | about $17 |

A repeat starts only when its worst case still fits (about $5.30 at 4 / 20), so the limit should be the likely cost plus
that: about $13 at 4 / 20. Requests are 9 to 32 kB; output is an estimate of 8,000 tokens a call.

### Known gaps

- **Item 4 is open.** No model has been measured, and no result is published.
- Rare mistakes that no task catches, for example the emergency stop ignored only while the full cycle settles, or a
  sensor flag kept from an earlier batch. A new task set may add them.
- The process times are scaled down. How to verify the real 10 to 15 minute cycle is B9's open question.
- Turbidity range and setpoint are provisional until the sensor is chosen; float mounting is an open item for the
  circuit diagram, so that a broken wire reads as the safe state.
- A program that hangs the PLC runtime ends as a sandbox fault, so its repeat is dropped and counted, not scored.

### Added in F7 (23 Dec 2026)

- **Scripted model.** Runs, reports and program versions say whether the scripted model wrote them (`scripted`: true,
  false, or null when it was not recorded). It is read from the settings pinned on the run; program versions store it
  (migration `0010`, filled in for existing versions). [`runs.md`](../specs/runs.md) §10b.
- **Passive diagram items** ([`plant-format.md`](../specs/plant-format.md) §8): drawing only. The loader refuses a tag,
  state or component on one. The filter column gives the wastewater plant a new version. Its ten reference traces were
  recorded again and are equivalent to the old ones; besides the plant version, only the count of Modbus requests in the
  run statistics differs. `benchmark/tasks/v1/lock.json` is unchanged.
- **Sandbox image `0.6.0`.** The driver in `0.5.0` refuses the new plant file, so every wastewater run would end as an
  internal error. Rebuild with `make sandbox-image`.
- **The AI ceiling** is stored by the first call that can cost money. A free scripted call used to store it, at zero by
  default, and every real call after that was refused. Migration `0011` removes such a zero from existing databases.
- `initial` on the scenarios of `GET /v1/plants`.

---

# B8 — Export & Interoperability

**Status:** PARTIAL (23 Dec 2026; item 3, the CODESYS import, is open) · **Gating ADRs:** — · **Frontend pair:** F8 · **Target window:** March

**Backend module (ADR-0017):** creates `aiplc_core.modules.exports`.

## Objective

Let verified programs leave the product in vendor-neutral formats that real engineering tools
import.

## Scope

- `.st` export with a header comment block: project, program version hash, verification result
  and level, provenance, draft label.
- PLCopen XML (TC6) export: POUs with an ST body, validated against the official TC6 schema.
  *Corrected 23 Dec 2026 (developer), both parts:*
  - **I/O variables are declared without addresses** (this line asked for addresses). In CODESYS `%QW0` and `%QX0.0`
    are the same memory, so the tank program's display value would overwrite two actuators, and an address could match real
    equipment by accident. Each variable's comment and an I/O table hold the verified address instead.
  - **No LD body** (this line said "where feasible"). ST is what was verified; see Deferred items.
- CODESYS import procedure (manual, on Windows), logged per release in `docs/evaluation/`.
- Report data needed for a printable ladder and verification report (F8 renders and prints).

## References

[Product overview: scope](../product/overview.md) · PLCopen TC6 XML specification

## Dependencies

**Depends on:** B6. **Depended on by:** F8.

## Modules and services

`packages/ladder/export`: `StExporter`, `PlcopenXmlExporter`. `aiplc_core.modules.exports` serves them.

## API work

**Contract published as `export.v1` — consumed by F8.**

| Endpoint                                                 | Purpose                         |
| -------------------------------------------------------- | ------------------------------- |
| `GET /v1/programs/{program_id}/export?format=st`         | Download `.st`                  |
| `GET /v1/programs/{program_id}/export?format=plcopen-xml` | Download PLCopen XML            |
| `GET /v1/programs/{program_id}/exports`                  | The verification status and which formats are available, so F8 can show them before a download (added 23 Dec) |

## Database work

None.

## Background jobs and workers

None (exports are fast).

## Security and authorization work

Tenant checks on export; filenames sanitised; XML built with a library, never string concatenation.

## Verification-integrity considerations

Exports of unverified or failed programs are allowed but labelled as such in the header.

## Testing requirements

| Level       | Requirement                                                   |
| ----------- | ------------------------------------------------------------- |
| Unit        | Golden export snapshots for each reference program            |
| Integration | XML validates against the TC6 schema in CI                    |
| Manual      | CODESYS import of each reference program, logged              |

## Frontend dependencies

**F8 consumes** `export.v1`.

## Integration dependencies

A Windows machine with CODESYS for the manual import test.

## Definition of Done

1. [x] `.st` and PLCopen XML exports implemented with provenance headers.
2. [x] XML validates in CI.
3. [ ] CODESYS import of all three reference programs logged as passing. **Open:** the developer runs it on their Windows 11 laptop
       ([checklist](../evaluation/codesys-import.md)). It does not hold up F8.

## Exit criteria

- Success criterion 5 (product overview) met.

## Deferred items

- TIA Portal and Studio 5000 import tests (need licences or trials).
- **LD body in the PLCopen XML** (decided 23 Dec 2026). It starts only after the ST import has passed in CODESYS, and needs
  its own check that the exported ladder behaves exactly like the verified ST. Until that check passes, an LD
  export must not carry the verified label.
- An audit event per export; choosing which run an export cites.

## Implementation notes

### Built (23 Dec 2026, `feature/b8-export-interoperability`)

- **Contract.** [`export.v1`](../specs/export.md) and two operations, one more than planned: `GET /v1/programs/{id}/exports` lets F8
  show the status and offer only what will work before a download.
- **Engine** (`aiplc_ladder.export`, framework-free). A reader splits a program into declarations and logic; `StExporter` writes a
  header above the unchanged source; `PlcopenXmlExporter` writes the XML with the standard library's XML builder.
- **The check on every export.** The finished XML is turned back into a program and compared with the saved one token by token. Only
  addresses and `CONFIGURATION` may differ, otherwise no file is sent. All 42 programs in the repository pass it, and the real compiler gives the
  same code for the saved program, the `.st` and the XML with its addresses put back (integration test, six programs).
- **No XML, with every reason,** when leaving the addresses out could change the meaning (two variables at one address, an address in the
  logic) or when tools read the text differently (pragmas, nested comments). The `.st` always works.
- **Verdict.** The newest run that passed or failed decides. An agent attempt that was not kept shows its own failed result.
- **An unlinked E-stop.** In the motor program an unlinked E-stop reads "not pressed". The file names each such input.
- **Integer width** (found in B6). Other controllers can calculate in 16 bits where STruC++ uses 32, so both files warn when a program
  adds, subtracts or multiplies integers.
- **Namespace.** The files use TC6 2.0 (`tc6_0200`), which CODESYS and TwinCAT write. The published schema is 2.01; CI validates the
  same document with only the namespace changed. Whether CODESYS accepts it is unproven until the import test.
- **The schema is not in the repository.** PLCopen states no licence for it, so `make tc6-schema` downloads it and checks its SHA-256.
  CI caches it and fails without it; locally those tests are skipped.

### The CODESYS import test (Definition of Done 3, open)

Everything is ready for one sitting: the [checklist](../evaluation/codesys-import.md) with a simulation table per program, whose steps are
tested against the reference programs, and the files made by the real API after real runs. When it has been run, fill in the
results log and tick item 3. If CODESYS refuses or drops something, fix the exporter and repeat the import.

---

# B9 — Hardware Targets & Deployment

**Status:** PARTIAL (23 Dec 2026; items 4 and 5 wait for the rig) · **Gating ADRs:** 0004, 0009, 0011, 0020, 0021 · **Frontend pair:** F9 · **Target window:** March–April

**Backend module (ADR-0017):** creates `aiplc_core.modules.deployments`.

## Objective

Deploy a verified program to the physical rig through the same runtime adapter, only after a
person approves at the rig, with every deployment audited.

## Scope

- **Target profiles:** `docs/specs/deploy-protocol.md` + `schemas/target-profile.schema.json`
  (tag → I/O board address map, runtime endpoint, board type); compatibility check (program I/O
  must fit the profile).
- **Site mode:** an API instance configured with `AIPLC_SITE_ID` runs at the rig; approvals and
  deployments to that site are accepted only by that instance.
- **Deployment lifecycle:** `requested → approved → deploying → running | failed`, plus `stopped`;
  stop at any time.
- **Approval:** typed confirmation showing program name, version hash, verification result and
  target; single-use approval token; approver recorded.
- **Audit log:** deploy, approve and stop events in the append-only `audit_events` table created
  in B3 (a database trigger already rejects update and delete).
- **Step-up:** approving and deploying use `RecentAuthDep` from B3 (password or TOTP within the
  last 10 minutes), with tests that a stale session is refused.
- **Process times** *(decided 23 Dec 2026)*: every process time of a program is a named value in one place.
  Changing one creates a new program version, which must pass verification with those times before it can be
  deployed. Times are never changed at deployment, so the request and approval endpoints accept none. A ladder
  timer holds its preset as a number (`ladder.v1`), so named times need an addition to the ladder model first.
- **Device status:** runtime state and I/O board link health through the adapter.
- **Firmware link:** integrate with hardware track H3 (Mega Modbus RTU firmware) and test on the
  bench.

## References

[ADR-0009](../adr/0009-deploy-through-runtime-adapter.md) · [ADR-0011](../adr/0011-hardwired-emergency-stop-on-reference-rig.md) ·
[ADR-0004](../adr/0004-plants-as-modbus-slaves.md) · Hardware track H2–H4 (index §10)

## Dependencies

**Depends on:** B7 (rig plant and profile draft), B1 adapter, hardware H3. **Depended on by:** F9.

## Modules and services

`packages/core`: `TargetService`, `DeploymentService`, `AuditService`. `packages/plc`: adapter
extended for on-site runtime and I/O board status.

## API work

**Contract published as `deploy.v1` — consumed by F9.**

| Endpoint                                         | Purpose                                         |
| ------------------------------------------------ | ----------------------------------------------- |
| `GET /v1/targets` · `POST /v1/targets`           | List and register target profiles               |
| `GET /v1/targets/{target_id}/status`             | Runtime and I/O board status                    |
| `POST /v1/deployments`                           | Request deployment of a verified run's program  |
| `POST /v1/deployments/{deployment_id}/approve`   | Approve with typed confirmation (site instance only) |
| `POST /v1/deployments/{deployment_id}/stop`      | Stop the running program                        |
| `GET /v1/deployments/{deployment_id}`            | Status and history                              |
| `GET /v1/audit?entity=deployment`                | Audit trail                                     |

## Database work

Tables `targets`, `deployments`, `audit_events` (append-only trigger).

## Background jobs and workers

`deploy_program` job (upload, start, confirm running); periodic target status refresh.

## Security and authorization work

- Only runs with outcome `passed` are deployable.
- Approval off-site is refused; approval tokens single-use and short-lived.
- Modbus never exposed beyond the plant network.
- Audit append-only at the database level.

## Verification-integrity considerations

The deployed program is the exact verified version (hash checked at upload and recorded in the
audit event). That includes its process times: a program verified with short times is a different
version from the one with the rig's times, and only the one that passed can be deployed.

**Answered (23 Dec 2026):** a 10 to 15 minute cycle is verified in real time, in a lane of its own
([ADR-0020](../adr/0020-verify-rig-times-in-real-time.md)).

## Testing requirements

| Level       | Requirement                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------ |
| Unit        | Deployment state machine; compatibility check                                                    |
| Integration | Deploy to a runtime container acting as the site; unverified program refused; off-site approval refused; direct database update of an audit row fails |
| Hardware    | Bench checklist (H4): every I/O, E-stop (hardwired and PLC), deploy, recovery after power loss — logged |

## Frontend dependencies

**F9 consumes** `deploy.v1`.

## Integration dependencies

Rig built (H2), firmware (H3). The laptop runs **Windows 11** (confirmed 23 Dec 2026): the Mega connects over USB on Windows while
the PLC runtime runs in Docker, so the serial link from the container to the Mega needs its own test before the rig is wired.

## Definition of Done

1. [x] Target profile spec and schema written.
2. [x] Deployment lifecycle, site-only approval and audit implemented.
3. [x] Unverified programs cannot be deployed, and a program whose process times changed counts as unverified.
4. [ ] The verified wastewater program runs the physical rig. **Open: the rig is not built.**
5. [ ] Bench checklist passed and logged. **Open: the [checklist](../evaluation/rig-bench-checklist.md) is ready, the rig is not.**

## Exit criteria

- Success criterion 3 (product overview) met.

## Deferred items

- Remote bridge for users' own controllers (ADR-0009). Raspberry Pi target.
- **Candidate:** scenarios of a long run side by side. A run would take minutes instead of about 75 (ADR-0020).
- **Candidate:** an organisation setting "a different person must approve". Requester and approver are stored
  separately already, so it needs no change of the data.

## Implementation notes (2026-12-23)

### What was built

- **Named process times** (`ladder.v1` `times`): a timer preset, or a comparison with a timer's `ET`, may name a time.
  It compiles to `VAR CONSTANT … : TIME`. `same_logic` says whether two programs differ only in the values of their
  named times. The agent writes named times (prompt v4), and the ladder view shows and edits them.
- **The plant `wastewater-rig`** (`rig_time_of: wastewater-sbr`): the same machine, rules and tolerances with a cycle of about
  11 minutes. Its volumes, flows and settling values are **provisional** until they are measured on the rig. A new value is a
  new plant version, and the program must pass again. The agent and the benchmark never run on it.
- **Long runs:** their own stream, worker (`long-runs`) and limits. The server first checks that the same logic passed on the
  current `wastewater-sbr`. The shortest scenario comes first, and the first failure ends the run.
- **Second factor for approval:** `sessions.mfa_verified_at` and its method, set by a code only. B13 reuses it.
- **Module `deployments`** and [`deploy.v1`](../specs/deploy-protocol.md): targets with fixed versions, requests, approval at the
  rig, stop, status, audit. Rules that must never break are also constraints and triggers in the database
  (migration `0014`).
- **Site worker** (`make site-worker`): the only code that talks to the runtime at the rig (`compose.rig.yaml`). It recompiles the
  verified source, stops the old program, uploads, starts, and lets the runtime prove by its MD5 which program runs.
- **Board firmware** (`firmware/mega-io/`) with a fail-safe core that is also the simulated board (`aiplc-sim board`), a
  generator for the pin map, a link test (`make site-link-test`), and a gateway for Windows.

### Differences from the plan above

- **The runtime's address is not in the target profile.** It is a site setting. A user who could type an address could
  point our server at any machine on its network.
- **Stop needs no step-up** and approving needs more than `RecentAuthDep`: a TOTP or recovery code (decided 23 Dec).
- **No `deploy_program` job.** The site worker reads the database twice a second. A stop cannot be lost, or wait behind a
  deployment, in a queue.
- **The rig has its own runtime**, separate from the one for development, so that a test can never load a program that moves
  the rig.

### Found on the way

- **A forged address passed as "at the rig".** The proxy of Next.js adds no client address and passes a forged
  `X-Forwarded-For` on. A live check found it. The web server at the rig (`make site-web`) now adds the address and proves it
  with a secret (`AIPLC_SITE_WEB_SECRET`); without the proof nothing can be approved. **Still open for B12:** behind `next start`
  alone, the same header lets a client choose the address that rate limits and audit events see. The production proxy must
  set it.
- **A stopped program came back** when the runtime restarted. After a stop, the worker loads an empty program.
- **A program that crashed cannot be stopped** through the runtime's API. The worker loads the empty program over it.
- **A returning link brings the old command first.** That is why the board waits until the program has read its zeros
  ([spike](../spikes/b9-site-link.md)).
- **Check A13** (minimum settling time) blamed a correct program when START was pressed within two seconds after the air
  pump had stopped. Fixed in both plants, so `wastewater-sbr` has a new version.
- **A test run ended a real run.** Two installations on one machine removed each other's sandbox containers, because each
  cleared away every run that its own database did not know. With runs of 75 minutes that matters. Sandboxes now carry a
  label for their installation (ADR-0016).
- Disabling TOTP and making new recovery codes now ask for a code, not only for a password.

### How it was tested

- **On the real runtime, simulated board, end to end:** deploy, E-stop, a short and a long cable pull, a restarted board, a
  killed runtime, a stop, and a restart after the stop. The motor stopped each time, and nothing moved again before
  START. The test runs in CI.
- **The firmware** in an emulated ATmega2560, and over a serial line with the runtime. No Arduino was used.
- **The rig plant on the real runtime:** the golden program passed all ten scenarios (75 minutes, no late step). All 19
  known-bad programs failed their named check there too, also without a late step.
- **`wastewater-sbr` again** on the real runtime after the change of A13: the golden program passed, and all 19
  known-bad programs failed their named check.
- **Live, through the app:** the server refused the rig run until the same logic had passed on `wastewater-sbr`. The long run
  then passed all ten scenarios in 71 minutes. Beside it a normal run passed in 64 s, a second long run was refused, and
  the sandbox tests ran for 38 minutes without disturbing it. Its program was approved with a code and deployed to the
  simulated rig. It ran after START, went off at a pulled cable and at the E-stop, and moved again only after START.
  The stop took 3.7 s with everything cleared.
- **Browser:** 155 mocked specs, and the live specs for sign-in, MFA, organisations, projects, plants and playground. The
  changed screens were looked at in 1440 and 1024 px. The live run and agent specs (`runs-browser`) run in CI only.

### Before items 4 and 5 can close

1. The developer runs the [serial test](../guides/rig-serial-test.md) as soon as there is a Mega, before anything is wired. The reset
   problem in its step 6 is the most likely trouble.
2. The circuit diagram fills in [`profile.yaml`](../../plants/wastewater-rig/profile.yaml): pins, levels and pull-ups, and a resistor
   from each output to its off level. Nothing is guessed, and until then the firmware does not build.
3. The rig is built and the [bench checklist](../evaluation/rig-bench-checklist.md) is passed.
4. Volumes, flows and settling values are measured and put in the plant, and the program passes again.

### For later phases

- **F9** builds on `deploy.v1`; the handover is in the frontend roadmap.
- **B13** must refuse platform staff for registering a target, requesting, approving and stopping (`roles.require_role` is
  the one place), with a test for each. The developer then needs a separate account without a staff role at the rig.
- `motor-start-stop` and the other small plants cannot be deployed: their E-stop is not normally closed.

---

# B10 — Composed Plants (Verification Level 2)

**Status:** COMPLETE · **Gating ADRs:** 0008 (level 2 accepted) · **Frontend pair:** F10 · **Target window:** April

**Backend module (ADR-0017):** changes `aiplc_core.modules.plants` (composed plants).

## Objective

Give processes without a reference plant closed-loop verification, using plants composed from the
tested component library and confirmed by the user.

## Scope

- Component library v2: conveyor with photo-eye, heater with temperature sensor, counter sensor,
  more as needed.
- `plant.schema.json` v2 (composition: components, connections, I/O bindings); validator for
  untrusted definitions (size, bounds, connectivity).
- `propose_plant` agent tool from a confirmed spec; user review and confirmation.
- Runs with a composed plant report verification level 2.
- Validation of the library: composed versions of the reference plants reproduce their reference
  traces within tolerance.

## References

[ADR-0008](../adr/0008-verification-levels-for-general-processes.md)

## Dependencies

**Depends on:** B7. **Depended on by:** F10.

## Modules and services

`packages/simulator`: `PlantComposer`, `CompositionValidator`, new components.
`packages/agent`: `tools/propose_plant.py`.

## API work

**Contract published as `plant-composer.v1` — consumed by F10.**

| Endpoint                                         | Purpose                                 |
| ------------------------------------------------ | --------------------------------------- |
| `GET /v1/plant-components`                       | Component catalogue with parameters     |
| `POST /v1/projects/{project_id}/plant/propose`   | Agent proposes a plant from the spec    |
| `GET /v1/projects/{project_id}/plant` · `PATCH`  | View and edit the draft plant           |
| `POST /v1/projects/{project_id}/plant/confirm`   | Lock a plant version                    |

## Database work

Table `project_plants` (versions, immutable once confirmed).

## Background jobs and workers

Proposal runs as a short job (model call).

## Security and authorization work

Composed definitions are untrusted: validated, bounded, simulated only in the sandbox.

## Verification-integrity considerations

Safety rules still fixed; reports state level 2 and the known limit recorded in ADR-0008.

## Testing requirements

| Level       | Requirement                                                                   |
| ----------- | ----------------------------------------------------------------------------- |
| Unit        | New components; validator negative cases                                      |
| Integration | Reference-plant equivalence within tolerance; proposal with a fake model; level-2 run |

## Frontend dependencies

**F10 consumes** `plant-composer.v1`.

## Integration dependencies

None beyond B7.

## Definition of Done

1. [x] ADR-0008 accepted for level 2.
2. [x] Component library v2 and composition validator implemented.
3. [x] Reference-plant equivalence passes.
4. [x] Agent proposal and user confirmation work; level-2 runs reported correctly.

## Exit criteria

- An unmodelled process (conveyor sorting) reaches level-2 verification end to end.

## Deferred items

- Free-form plant physics authored by users.

## Implementation notes (2026-12-25 to 2026-12-26)

- Published [plant-composer.v1](../specs/plant-composer.md). The plants module owns
  project versions. The agent coordinates authorised project access, spec snapshots,
  budgeted Taskiq proposals and audited confirmation through module interfaces.
- The v2 graph reuses component references and port bindings. The simulator replays
  recorded PLC outputs and compares motor, tank and wastewater traces under the existing
  tolerances. Only the expected version difference is normalised for comparison.
- The scripted conveyor exercises nominal operation, emergency stop and stuck feedback.
  The simulator rejects a controller that ignores the photo-eye. The API tests cover
  access, stale revisions, invalid edits, failed proposals, confirmation and run pinning.
- Updated the run workspace, reports and export labels for composed plants. The dedicated
  proposal review screen remains in F10.
- The conveyor sorting integration test passed with the scripted provider, the pinned
  compiler, the sandbox and OpenPLC. It confirmed the specification, proposed and edited
  the plant, locked the reviewed version and obtained a passing level 2 report. The
  project access tests passed, including replay after a later proposal and rejection
  of mismatched specification versions. No paid provider or hardware was used.
- Migration `0015` protects confirmed models against updates. Rebuild the sandbox
  image as `aiplc/sandbox:0.8.0`. On this cloud host Docker copies image layers on
  startup. The [development settings](../guides/development.md) allow up to 600 seconds
  for that work. Production limits are unchanged.
- While testing the sandbox, malformed display reads delayed simulation steps during
  error logging. The recorder now treats a partial read as a gap before buffering it.
  The driver tests cover recovery and keep the original timing checks.
- The full `make check` run exposed a version 1 diagnostic regression, now fixed.
  The affected Python tests passed across reruns. The cloud host still intermittently
  misses the driver’s zero-late-step assertion, also reproduced on the unchanged
  `main` simulator. A clean single run remains unverified. Web tests passed separately
  (946 passed, two skipped), as did lint, types and both generated contract checks.
- Verification covers the confirmed model. The same misunderstanding can affect both
  the proposed plant and the program. Reports explain that limit and composed runs
  are ineligible for hardware deployment.

---

# B11 — Evaluation & Benchmark v1

**Status:** PARTIAL · **Gating ADRs:** 0012 · **Frontend pair:** F11 · **Target window:** April–May

**Backend module (ADR-0017):** extends `aiplc_core.modules.evaluation` from B7.

## Objective

Produce the results chapter's main evidence: a reproducible benchmark comparing the agent with and
without the verification loop across both providers.

## Scope

- 20–30 tasks across all plants and levels; repeats (≥ 3 per task and configuration).
- Both providers' leading models; pinned model ids and prompt versions; seeds.
- Statistics: pass rates with bootstrap confidence intervals, rounds, time and cost distributions,
  fault-case pass rate, failure taxonomy.
- Results document `docs/evaluation/benchmark-results.md` with tables and figures generated from
  stored results.
- Default model chosen from results (ADR-0012), recorded.

## References

[ADR-0012](../adr/0012-ai-provider-chosen-by-benchmark.md) · `docs/specs/benchmark.md`

## Dependencies

**Depends on:** B7 (B10 for level-2 tasks if done). **Depended on by:** F11.

## Modules and services

`benchmark/`: statistics, figures, report generator.

## API work

**`benchmark.v1` extended — consumed by F11:** per-task results, configuration comparison,
distributions.

## Database work

Benchmark tables gain configuration and repeat indexes.

## Background jobs and workers

Long benchmark sweeps at low priority with a total budget cap.

## Security and authorization work

Budget cap; no user data in benchmark artefacts.

## Verification-integrity considerations

Benchmark and product share one harness; no benchmark-only shortcuts.

## Testing requirements

| Level       | Requirement                                          |
| ----------- | ---------------------------------------------------- |
| Unit        | Statistics functions against hand-computed fixtures  |
| Integration | A small sweep reproduces identical stored metrics    |

## Frontend dependencies

**F11 consumes** the extended `benchmark.v1`.

## Integration dependencies

AI budget for the sweep (agreed with the team).

## Definition of Done

1. [x] Task set complete and reviewed.
2. [ ] Sweep run on both providers with repeats.
3. [ ] Results document generated from stored results and reproducible.
4. [ ] Default model decision recorded.

## Exit criteria

- Success criterion 4 (product overview) met.

## Deferred items

- User-study results (with practising engineers) — tracked in B12/F12 if time allows.

## Implementation notes (26 Dec 2026)

**Partial by agreement.** This phase covers the unpaid work. Items 2–4 and the exit criterion
remain open. The [operator guide](../../benchmark/README.md) gives the commands and the
[protocol](../specs/benchmark.md#9-evaluation-protocol-b11) fixes the comparison before any paid run.

- Reviewed and locked 24 tasks in v2. The original ten v1 definitions are reused by reference.
  The motor, tank and short wastewater reference plants each have four tasks. Six tasks use
  the product composer with fixed components, and six use the specification bench. The real-time
  rig stays out. Both versions are unfrozen. B7's ten-task instructions now select v1 explicitly.
- Compare repaired with first-answer ladder on the same held-out scenario. Both share a first
  generation and language, so the difference measures the whole loop. Comparing repaired with
  validated separates simulation feedback. The independent Structured Text answer also changes
  language. Keep the four stages and both visible and held-out rates.
- The runner pins two configurations and matches seeds across at least three repeats. Both
  draw on one lifetime ceiling, in addition to the monthly limits. Reservations include retries
  and unanswered calls. Member runs retain priority. Migration `0016` indexes configurations and repeats.
- The signed-in `benchmark.v1` API adds statistics, per-task verification method and matched
  comparison of published summaries. The report generator writes Markdown, SVG, CSV and JSON.
  It resamples whole tasks for intervals and reports dropped repeats separately.
- The F7 page labels difficulty and explains sample limits independently of task count.
  F11 retains the dashboard work. The API and TypeScript contracts are updated together.

**Verification**

- Checked the two locks, prompt separation, traceability and both ladder fixtures at three
  simulated delays. All 49 real-runtime checks passed across the initial runs and isolated
  reruns. Under concurrent load three compiles timed out and three passing programs missed
  assertions. The same six checks passed in isolation without changing their criteria. These were
  fixture checks. The scoring protocol forbids redrawing a model answer after a failed check.
- Hand-calculated estimates, mismatched settings, paired exclusions, provider readiness,
  shared spending, version drift, resume and publication guards are covered by tests.
  The migration and schema check passed, along with ten browser checks for the F7 page.
- Ran a one-task rehearsal on OpenPLC with two scripted configurations and three repeats each.
  All six repeats scored with zero spend. Two fresh CLI processes rebuilt the same eight files
  byte for byte from stored data. These local previews demonstrate reproducibility only.
  With one task the report correctly omits the confidence intervals.
- `make check` passed on a complete rerun (2,052 Python and 957 web tests). A scripted
  program test had failed an emergency-stop scenario under load and passed both alone and
  on the full rerun. The two live API checks passed separately. Two firmware checks skipped
  because the AVR build tools were unavailable.

**Remaining work.** Obtain team approval for the live checks and sweep budget. Verify both
keys, model IDs and prices, review and freeze v2, run both models and inspect exclusions.
Rebuild and compare the report files before publishing the summaries and the results chapter.
Record the default model decision under ADR-0012 only after reviewing those measurements.

---

# B12 — Beta Hardening & Operations

**Status:** PARTIAL · **Gating ADRs:** 0010, 0018 (accepted 18 Dec) · **Frontend pair:** F12 · **Target window:** May onward, after B13/F13

**Implementation notes (2026-12-27).** Local work includes the [account contract](../specs/account-data.md),
migration 0018, versioned acceptance, immediate session revocation, a seven-day cancellation
link and worker cleanup. [Operations](../guides/operations.md) covers the daily restore
drill, aggregate monitoring, incident actions and Locust profiles. See the
[review and measurements](../evaluation/b12-local.md) for open critical image findings.
Keep the hosted checks open until the hosting account and budget are agreed. Staging restore,
TLS and mail DNS, live telemetry, final licence and security review, launch policy approval
and invitation-only rollout remain outstanding.

**F12 implementation notes (2026-12-28).** The local [account contract](../specs/account-data.md)
now includes private acceptance history and checks on protected HTTP and live run access.
Staff checks preserve route concealment and expose pending deletion on user detail. Account
recovery, current identity, policy review, export and self-deletion remain available before
acceptance. No schema migration was needed. [Local readiness evidence](../evaluation/f12-local.md)
does not clear the hosting or security gates.

**Backend module (ADR-0017):** adds account export and the deletion workflow to `identity` (and
the modules whose data it must remove), and a staff entry point for deletion to `admin`. Under
ADR-0018 the `admin` module is created in B13 and `usage` in B4; this phase originally planned
both, and its admin endpoints and beta invitations moved to B13 (18 Dec).

## Objective

Run the product safely for invited outside testers: hosted, observable, backed up, reviewed for
security and held within cost limits.

## Scope

- Hosting: container host with Docker for workers; staging and production environments; deploy
  workflow; secrets management.
- Observability: Sentry (API, worker), metrics for loop pass rate and cost per run, alerts.
- Backups with a tested restore.
- Rate limit and quota tuning (the defaults; staff change one user's or organisation's limits in
  the B13 console). Registration is switched to invitation-only for the beta with B13's
  registration mode and beta invitations.
- Privacy: account deletion and data export; terms and privacy acceptance recorded. The privacy
  notice states that platform staff see account metadata for support, security and billing and
  that every staff access is recorded (ADR-0018 §5). Staff can start a deletion from the console
  through the same workflow, with a reason.
- Email deliverability for account email (B3): a domain mailbox with SPF, DKIM and DMARC.
- Audit-log retention policy (B3's `audit_events` holds IP addresses and user agents).
- **From B9:** the production proxy must set `X-Forwarded-For` itself. Behind `next start` alone a client chooses the address
  that the rate limits and the audit log see.
- Security review (OWASP ASVS 5.0: re-check B3's level 2 checklist for authentication and sessions,
  level 1 elsewhere, and B13's checklist for the admin console and every `platform.py`),
  dependency and container scanning (Trivy),
  sandbox escape tests, licence register re-check.
- Load test of the worker pool (k6 or Locust).
- Incident runbook, including the console and `aiplc-admin` procedures from B13 (suspend,
  end sessions, pause AI and runs, grant and revoke staff roles).

## References

[ADR-0010](../adr/0010-product-grade-baseline.md) · [ADR-0018](../adr/0018-platform-administration.md) · [Security policy](../../SECURITY.md)

## Dependencies

**Depends on:** B4, B5, B13 (all product phases ideally). **Depended on by:** F12.

## Modules and services

`identity`: `AccountDataService` (export, deletion workflow), terms acceptance; `admin`: the staff
deletion entry point (calls the same workflow).

## API work

**Contract published as the account data endpoints, plus one `admin.v1` addition — consumed by F12.**
The rest of `admin.v1` (usage overview, limits, beta invitations and everything else staff use)
is B13's ([ADR-0018](../adr/0018-platform-administration.md)).

| Endpoint                                        | Purpose                                                     |
| ----------------------------------------------- | ----------------------------------------------------------- |
| `GET /v1/me/export`                             | Export my data                                              |
| `DELETE /v1/me`                                 | Request account deletion                                    |
| `POST /v1/auth/deletion/cancel`                  | Cancel a pending deletion with the emailed token              |
| `POST /v1/me/terms`                             | Record terms and privacy acceptance                         |
| `POST /v1/admin/users/{user_id}/deletion`       | Staff start the same deletion workflow (administrator, reason) |

## Database work

Table `terms_acceptances`; deletion workflow (soft then hard delete). Beta invitations and the
registration mode are B13's.

## Background jobs and workers

Account deletion job; daily backup verification job.

## Security and authorization work

Review findings fixed, the B13 console and every `platform.py` included; no open critical
issues. A deletion started by staff needs the administrator role, a step-up and a reason, like
every B13 action.

## Verification-integrity considerations

Production keeps every guarantee in index §5; the staging golden path runs on each deploy.

## Testing requirements

| Level    | Requirement                                                   |
| -------- | ------------------------------------------------------------- |
| Security | ASVS L1 checklist; Trivy clean of criticals; sandbox escape tests |
| Load     | Worker pool sustains target concurrent runs without leaks      |
| Recovery | Restore from backup into staging                              |

## Frontend dependencies

**F12 consumes** the account data endpoints and the `admin.v1` deletion action.

## Integration dependencies

Hosting account and budget agreed with the team.

## Definition of Done

1. [ ] Staging and production deployed from CI.
2. [ ] Sentry, metrics and alerts live.
3. [ ] Backup restore tested. Local disposable restore passed, staging remains open.
4. [ ] Security review complete with no open critical findings.
5. [ ] Invitation-gated beta open (registration mode and beta invitations from B13).
6. [x] [Draft privacy notice](../product/privacy.md) states staff visibility and which access is recorded. F12 publication remains open.

## Exit criteria

- Success criterion 6 (product overview) met.

## Deferred items

- Billing and SSO (product overview: Later). Teams arrived in B3.
- **Candidate (from F7, 23 Dec): public share links for a report.** For readers outside the organisation. Each link
  expires, can be revoked, and its creation, use and revocation are audited. The sharer chooses whether the program is
  included or only the results. Reports are for organisation members until then.

---

# B13 — Platform Administration

**Status:** COMPLETE · **Gating ADRs:** 0013, 0017, 0018 (accepted 18 Dec) · **Frontend pair:** F13 · **Target window:** May, after F11 and **before B12**

**Backend module (ADR-0017, ADR-0018):** creates `aiplc_core.modules.admin`, the last module in
the dependency order, and adds a `platform.py` to every module whose data staff need.

**Worked before B12** (index §1): B12's security review, load test, runbook and hosting must
cover the console, and the beta needs its suspension, session and spending controls. The number
is 13 because phase IDs are permanent (index §12).

## Objective

Give the Zoralogic team (platform staff) a safe way to see what is happening across every
organisation and to act on it: suspend abuse, end sessions after a compromise, stop AI spending,
help a user who has lost their authenticator, and check the service is healthy. Customers' content
stays private, every staff action is recorded, and no staff action can weaken a verification
result.

## Scope

- **Spec first:** `docs/specs/admin.md` (`admin.v1`), with the permission matrix of ADR-0018 §1,
  every endpoint, error code and audit event, written and accepted before code.
- **Platform staff:** `platform_staff` table; roles `support` and `administrator`; granted and
  revoked only with the `aiplc-admin` command (verified email and TOTP required); staff actions
  never target staff accounts.
- **Access checks** on every `/v1/admin/*` route (ADR-0018 §2): session, platform role (else
  `404`), an MFA-verified session within 30 minutes, the role's permission; for writes a TOTP
  step-up within 10 minutes and a reason; for platform-wide actions a typed confirmation.
  Optional `AIPLC_ADMIN_ALLOWED_NETWORKS`. Rate limits per staff user. Reuse B9’s
  `sessions.mfa_verified_at` and `mfa_method` for sign-in and step-up.
- **`platform.py` interfaces** in `identity`, `organizations`, `projects`, `runs`, `usage`,
  `agent`, `audit` and `deployments` (and any later module the console reads), and the
  import-linter contract that only `modules.admin` imports them.
- **Overview:** users (total, verified, active in 7 and 30 days, suspended), organisations, projects,
  runs today and this month by outcome, queue depth and oldest queued job, worker and sandbox
  health, AI spend today and this month against the global budget, deployments by status.
- **Users:** search by email prefix or id; detail (ADR-0018 §4); suspend and reactivate; end all
  sessions; resend the verification email; send the standard password-reset email; start and
  cancel a support-led MFA reset (ADR-0018 §6); set per-user limits.
- **Organisations:** list and search; detail with members, roles, counts, spend and deployments;
  suspend and reactivate; set per-organisation limits.
- **Runs:** platform-wide list with filters (status, organisation, mode, time); metadata detail;
  cancel a queued or running run.
- **Usage and cost:** spend by day, organisation, provider and model; set the global monthly
  budget; pause and resume AI calls; pause and resume new runs.
- **Sessions:** end every session on the platform except the acting staff session.
- **Beta gate:** registration mode `open | invitation | closed`; beta invitations (create, list,
  revoke) checked at registration.
- **Deployments (from B9):** read-only list of targets and deployments with status. Staff never
  approve or deploy.
- **Audit:** platform-wide audit search; an `admin.*` event with a reason for every staff write
  and an `admin.viewed` event for every single-user or single-organisation view and every search.
- **Notifications:** emails to the affected user (suspended, reactivated, sessions ended, MFA reset
  started, completed or cancelled) and to every administrator when a role is granted or revoked.
- **`aiplc-admin` command:** `grant-role`, `revoke-role`, `list-staff`, and break-glass
  `suspend-user`, `reactivate-user` and `revoke-sessions` (one user or `--all`) for when the web
  console is unavailable; all audited with the operating-system user recorded.
- **`/v1/me`** gains `platform_role` (null for customers): an additive change to `auth.v1`.

## References

[ADR-0018](../adr/0018-platform-administration.md) · [ADR-0017](../adr/0017-modular-monolith-backend.md) ·
[ADR-0013](../adr/0013-own-authentication-service.md) · [`auth.v1`](../specs/auth.md) ·
[`organizations.v1`](../specs/organizations.md) · [session policy](../specs/session-policy.md) ·
B3's ASVS 5.0 checklist (rows 6.4.4, 7.4.2, 7.4.5)

## Dependencies

**Depends on:** B3, B4 (runs, `usage`), B5 (ledger, budget, AI switch), B9 (deployments view).
**Depended on by:** F13, B12.

## Modules and services

`admin`: `StaffService` (roles, `StaffActor`), `AdminAccessDep` (the four checks), `OverviewService`,
routers, `cli.py` (`aiplc-admin`, declared in `packages/core/pyproject.toml`).
`identity.platform`: user search and detail, suspend, reactivate, end sessions (one user, everyone),
send verification and reset emails, `MfaResetService`, registration mode, beta invitations.
`organizations.platform`: list, detail, suspend, reactivate. `projects.platform`: counts.
`runs.platform`: list, metadata, cancel, run-intake switch, queue and worker health.
`usage.platform`: limits, spend reports, budget, AI switch. `agent.platform`: round and cost
metadata. `deployments.platform`: read-only list. `audit.platform`: search.

## API work

**Contract published as `admin.v1` — consumed by F13.** The spec fixes the shapes; this table is
the plan. `S` = `support`, `A` = `administrator`; every write needs a reason and a step-up.

| Endpoint                                             | Role | Purpose                                              |
| ---------------------------------------------------- | ---- | ---------------------------------------------------- |
| `GET /v1/admin/overview`                             | S    | Counts, health and spend against budget              |
| `GET /v1/admin/users`                                | S    | Search users (email prefix, id, status); paginated   |
| `GET /v1/admin/users/{user_id}`                      | S    | User detail (audited view)                           |
| `POST /v1/admin/users/{user_id}/suspend`             | A    | Suspend; revokes every session                       |
| `POST /v1/admin/users/{user_id}/reactivate`          | A    | Reactivate                                           |
| `POST /v1/admin/users/{user_id}/sessions/revoke`     | S    | End all of the user's sessions                       |
| `POST /v1/admin/users/{user_id}/verification-email`  | S    | Resend the verification email                        |
| `POST /v1/admin/users/{user_id}/password-reset-email`| S    | Send the standard reset email                        |
| `POST /v1/admin/users/{user_id}/mfa-reset`           | A    | Start a support-led MFA reset                        |
| `DELETE /v1/admin/users/{user_id}/mfa-reset`         | A    | Cancel a pending MFA reset                           |
| `PUT /v1/admin/users/{user_id}/limits`               | A    | Set or clear per-user limit overrides                |
| `GET /v1/admin/organizations`                        | S    | List and search organisations                        |
| `GET /v1/admin/organizations/{organization_id}`      | S    | Organisation detail (audited view)                   |
| `POST /v1/admin/organizations/{organization_id}/suspend` | A | Suspend; cancels queued runs                       |
| `POST /v1/admin/organizations/{organization_id}/reactivate` | A | Reactivate                                       |
| `PUT /v1/admin/organizations/{organization_id}/limits` | A  | Set or clear per-organisation limit overrides        |
| `GET /v1/admin/runs`                                 | S    | Platform-wide run list (metadata)                    |
| `GET /v1/admin/runs/{run_id}`                        | S    | Run metadata (no program, spec, prompts or trace)    |
| `POST /v1/admin/runs/{run_id}/cancel`                | A    | Cancel a queued or running run                       |
| `GET /v1/admin/usage`                                | S    | Spend by day, organisation, provider and model       |
| `PUT /v1/admin/usage/budget`                         | A    | Set the global monthly AI budget                     |
| `GET /v1/admin/switches`                             | S    | AI calls and new runs: on or paused                  |
| `PUT /v1/admin/switches/{switch}`                    | A    | Pause or resume (typed confirmation)                 |
| `POST /v1/admin/sessions/revoke-all`                 | A    | End every session except this one (typed confirmation) |
| `GET /v1/admin/registration`                         | A    | Registration mode                                    |
| `PUT /v1/admin/registration`                         | A    | Set `open`, `invitation` or `closed`                 |
| `GET /v1/admin/beta-invitations`                     | A    | List beta invitations                                |
| `POST /v1/admin/beta-invitations`                    | A    | Invite an email address                              |
| `DELETE /v1/admin/beta-invitations/{invitation_id}`  | A    | Revoke                                               |
| `GET /v1/admin/deployments`                          | S    | Targets and deployments (read-only)                  |
| `GET /v1/admin/audit`                                | S    | Search the audit log                                 |
| `GET /v1/admin/staff`                                | S    | List staff (read-only; roles change only by command) |

Error codes added (final names in the spec): `account_suspended` (403, at sign-in after a correct
password), `organization_suspended` (403, on actions that start work), `runs_paused` and
`ai_paused` (on starting work while a switch is paused), and a `403` asking for a fresh TOTP in
the console. Missing reasons and wrong confirmations are `422 validation_error`.

## Database work

`platform_staff` (admin); `users.suspended_at`, `users.suspension_reason`,
`mfa_reset_requests`, `beta_invitations` and the registration
mode (identity); `organizations.suspended_at`, `organizations.suspension_reason`
(organizations); the run-intake switch (runs). `usage_limits`, the budget and the AI switch
already exist from B4 and B5. Every migration is reversible and every new cross-module foreign key
is listed in its owner's `models.py` docstring with its `ON DELETE` behaviour (ADR-0017 rule 5).

## Background jobs and workers

- `complete_mfa_reset`: runs when a reset's 24-hour waiting period ends, unless cancelled.
- Notification emails through the existing outbox (ADR-0015), after the transaction commits.
- Switches and registration mode must take effect in at most 30 seconds.

## Security and authorization work

- The four access checks on every admin route; `404` for customers on every `/v1/admin/*` path.
- The permission matrix enforced in `platform.py` (the `StaffActor`), not only in routers.
- No endpoint changes platform roles; staff cannot act on staff accounts.
- Response schemas carry metadata only (ADR-0018 §4).
- An ASVS 5.0 checklist for the console: 6.4.4, 7.4.2 (disable), 7.4.5, 8.2.1, 8.3.1, 8.4.1
  (staff routes are the only cross-tenant path, all audited), 8.4.2 (L3, partly: MFA-bound
  sessions, step-up, reasons, audit, optional network check; no device posture), 16.3.2, 16.3.3.

## Verification-integrity considerations

Staff powers stop at the edge of verification (index §5):

- No admin route changes a run's outcome, assertion results, report, trace, provenance or the
  safety rules, and completed runs stay immutable (database trigger from B4).
- A run cancelled by staff ends `cancelled`, never `passed`; the audit event names the staff
  member and the reason.
- Staff never approve a program or deploy (ADR-0009 on-site approval stands).
- Pausing AI calls ends agent runs the same clean way as an exhausted budget.

## Testing requirements

| Level       | Requirement                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------------- |
| Unit        | Permission matrix (every action × `support`, `administrator`, customer); `StaffActor` checks; MFA reset state machine; switch propagation |
| Integration | Suspend → every session revoked, sign-in `403 account_suspended`, no reset email; reactivate; organisation suspend → new run `403`, queued runs cancelled; pause AI → running agent run ends cleanly, next start refused; pause runs; end everyone's sessions; MFA reset start → link → password → wait → reset applied, and cancel; limits override takes effect on the next run; registration modes and beta invitations |
| Security    | Every `/v1/admin/*` route answers `404` to a signed-in customer (parametrised route sweep); `403` without an MFA-verified session and without step-up for writes; staff cannot target staff; no route changes roles; a schema test fails if an admin response gains a content field (source, spec, prompt, log, trace); every write route writes exactly one `admin.*` event with a reason; detail views and searches write `admin.viewed`; rate limits; network allowlist when set |
| Integrity   | Staff cancel ends `cancelled`; no admin route alters a completed run or a report (route sweep)  |
| CLI         | Grant refused without verified email or TOTP; grant, revoke and break-glass commands audited    |
| Contract    | `openapi.json` and generated client include `admin.v1`; spec examples validate                   |

## Frontend dependencies

**F13 consumes** `admin.v1` and `platform_role` in `/v1/me`.

## Integration dependencies

Seed data: the development seed grants `administrator` to a seed user with a TOTP secret printed
only in development, plus a `support` user, a suspended user and a suspended organisation, so F13
needs no hand-made fixtures. A Playwright fixture for a staff session (sign-in with TOTP).

## Definition of Done

1. [x] ADR-0018 accepted (18 Dec).
2. [x] `docs/specs/admin.md` accepted before the code that depends on it.
3. [x] `admin` module and the `platform.py` interfaces in place; the import-linter contract is
   shown to fail on a deliberate bad import.
4. [x] Every `admin.v1` endpoint implemented with the permission matrix tested.
5. [x] Access checks (404, MFA-verified session, step-up, reason, typed confirmation) tested.
6. [x] Suspension, session ending, MFA reset, limits, switches, registration mode and beta
   invitations work end to end, with their emails.
7. [x] Every staff write and view audited; the metadata-only schema test passes.
8. [x] `aiplc-admin` works and is documented in the development guide.
9. [x] B3's ASVS rows 6.4.4, 7.4.2 (disable) and 7.4.5 marked met; the console checklist recorded.
10. [x] Seed data and the staff Playwright fixture exist.
11. [x] Architecture overview, glossary and CHANGELOG updated.
12. [x] Platform staff are refused all four deployment actions of B9 (register a target, request, approve, stop), with a
    test for each.

## Exit criteria

- The beta minimum works from the console and from the command line: suspend and reactivate,
  end sessions (one user and everyone), pause AI and runs, the overview and the audit view.
- B12 can open the invitation-gated beta.

## Implementation notes (27 Dec 2026)

- [admin.v1](../specs/admin.md) was accepted before the staff routes. The 32 operations
  are in OpenAPI and the generated TypeScript client. The server checks the current role on
  every request and every owning module checks the action. Only the CLI manages roles.
  It also covers overview, audit and both switches so the beta minimum works during a console
  outage. See the [operator commands](../guides/development.md#platform-administration).
- Migration 0017 adds staff, suspension, recovery, registration, invitations and run intake.
  B9 already stored both MFA fields on `sessions`. A recovery code permits 30 minutes of
  reads. A write requires TOTP within ten minutes and otherwise gives `totp_required` while
  the read proof is fresh. Policy reads go directly to PostgreSQL, so no cache expiry is needed.
  Worker availability uses the last successful queue sweep and sandbox inspection (150 s TTL).
- Customer work for B13 is also recorded under F13. The invited address and a single-use,
  seven-day email token must match, then normal verification follows. Recovery requires an
  email link and password, then a 24-hour cancellation window. The mail worker processes due
  resets from the database each minute. The sign-up and recovery pages clear URL fragments.
  F13 added the console and verified the P13 workflow against these routes.
- **F13 follow-up (27 Dec 2026).** [auth.v1](../specs/auth.md) exposes
  `admin_read_expires_at` and `admin_write_expires_at` on `GET /v1/me`. The session service
  computes both timestamps for the response and staff access checks. A recovery code
  cannot extend write access. Customers receive null for both fields. OpenAPI and the
  TypeScript contract were regenerated. No database migration was required.
- The CLI and API share actions and audit records. Account changes notify the affected
  address, role changes notify administrators, and staff see only the allowed metadata.
  Suspension ends sessions in the same transaction. Organisation suspension cancels queued
  runs and prevents new work. A member can still stop a rig for safety. Staff cannot perform
  any of the four rig actions, even with a tenant role that normally permits one.
- Cancellation and the terminal transition now serialize on the run row. A cancellation
  accepted during evaluation wins over a late verdict. Tests cover the race, immutable
  finished reports and a staff cancellation on the real sandbox and OpenPLC pair, including
  container teardown.

### ASVS 5.0 checklist

| Requirement | Result | Evidence |
| --- | --- | --- |
| 6.4.4 | Met | Recovery codes or verified email link and password, delay, cancellation and notice |
| 7.4.2 (disable) | Met | Suspension immediately revokes all sessions and challenges. Deletion remains B12 |
| 7.4.5 | Met | End one user's sessions or all sessions, preserving only the web operator's current session |
| 8.2.1, 8.3.1 | Met | Deny by default in the shared access dependency and staff action checks in owning modules |
| 8.4.1 | Met | Customer route sweep gives 404. Only admin imports cross-tenant interfaces. Detail views, searches and writes audited per ADR-0018 |
| 8.4.2 (L3) | Partly met | MFA, fresh TOTP, reasons, confirmations, rate limits and optional CIDRs. No device posture checks |
| 16.3.2, 16.3.3 | Met | Append-only actor and subject records plus the existing denial, origin and throttling logs |

### Verification

- Migrated up, down to 0016 and back, and checked migration drift. A temporary import of
  `identity.platform` from `projects.platform` failed the import check. With it removed,
  all 20 contracts passed.
- The assembled API tests use PostgreSQL, Redis and the mail job. They sweep all operations,
  check roles, MFA windows, confirmations, rate and network limits, audit reasons, response
  fields, session loss, recovery, invitations, spend controls, quotas and the CLI.
- Chromium covered keyboard submission and the customer forms at 1024 and 1440 px in both
  themes. The live test used development TOTP, the API, worker and Mailpit for a beta
  invitation, verification, recovery confirmation and cancellation.

- `make check` ran in stages across a workspace restart. Of 2,073 non-integration Python
  cases, 2,062 passed and 11 skipped locally (nine require the PLCopen schema, whose host
  was blocked, and two require the AVR toolchain). The security inventories now explicitly
  classify both public recovery routes, the organisation endpoints and staff cancellation.
  A 70-test recheck passed, including both benchmark cases and the simulator timing case
  that had failed earlier. Timing thresholds were unchanged.
- All 20 import contracts, lint, types, OpenAPI and generated-contract checks passed.
  963 web tests passed in the default suite and the two live health tests passed separately
  against the local API. This phase used scripted models, with no paid calls.

## Deferred items

- **Candidate:** consented, time-limited support access to one project (the customer grants it,
  every read audited).
- **Candidate:** the console on its own origin (ADR-0018 option 3) if the customer base or a
  security review calls for it.
- **Candidate:** two-person approval for platform-wide actions.
- **Candidate:** a maintenance banner shown to all users; email announcements (needs consent).
- **Candidate:** organisation owners see staff actions on their organisation in their own audit
  view.
- **Candidate:** alerts on unusual staff activity (with B12 observability).
- **Candidate:** CSV export of admin lists; product analytics beyond counts.
- **B12:** staff-initiated account deletion through the deletion workflow.
- Billing administration (product overview: Later).
