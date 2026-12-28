# Roadmap Index — Zoralogic

**Version:** 1.0 · **Created:** 2026-12-17 · **Status:** Approved (2026-12-17)

| Document                                       | Purpose                                                          |
| ---------------------------------------------- | ---------------------------------------------------------------- |
| [`backend-roadmap.md`](./backend-roadmap.md)   | 14 backend phases, `B0`–`B13`                                    |
| [`frontend-roadmap.md`](./frontend-roadmap.md) | 14 frontend phases, `F0`–`F13`                                   |
| [`../adr/`](../adr/README.md)                  | Architecture decision records that gate phases (§7)              |
| [`../specs/`](../specs/README.md)              | Contracts written before the code that depends on them           |
| [`../architecture/overview.md`](../architecture/overview.md) | Containers, verification loop, run lifecycle, security model |

---

## 1. How to Use the Roadmaps

The work is split into **backend phases** (`B0`–`B13`) and **frontend phases** (`F0`–`F13`) that
are worked **alternately in pairs**. One work session (one developer, or one agent session)
takes **one phase**: a focused phase produces better code, cleaner pull requests and testable
boundaries.

**The right result comes first.** A phase is the unit of focus, not a fence between backend and
frontend. When a phase needs work on the other side to deliver its result correctly (a contract
field, an endpoint, a simulator change, a UI fix), it does that work in its own branch: spec or
contract first, tests on both sides, recorded in the Implementation notes of both roadmaps. "That
belongs to the other roadmap" is never a reason to choose a worse option or leave something wrong.

### Working order

```text
B0 → F0 → B1 → F1 → B2 → F2 → B3 → F3 → B4 → F4 → B5 → F5 → B6 → F6 → B7 → F7   (proposal seminar)
   → B8 → F8 → B9 → F9 → B10 → F10 → B11 → F11 → B13 → F13 → B12 → F12             (progress seminars, beta, final)
```

**B13/F13 come before B12/F12** ([ADR-0018](../adr/0018-platform-administration.md)): the platform
administration console must exist before the hosted beta opens, and B12's security review, load
test and runbook must cover it. Phase IDs are permanent (§12), so the new pair took the next
number rather than renumbering.

1. Finish backend phase `Bn`, including its Definition of Done and its published contract.
2. Then build frontend phase `Fn`, which consumes exactly that contract. This proves the contract
   end to end and gives a real UI to test against.
3. Only then move to `Bn+1`.

Deviation from this order is allowed only with a stated reason recorded in the phase's
Implementation notes (for example, a frontend phase that can start before its backend, see §5).
Never skip a phase silently.

### Starting a phase (agents and humans)

In Claude Code, run **`/start-phase`** (next phase in the order) or **`/start-phase B1`** (a
specific phase); the command is defined in `.claude/commands/start-phase.md`. It performs the steps below and proposes a plan before writing code. Other
tools follow the same steps by hand.


1. Read `AGENTS.md`, then this index, then the phase's own section in its roadmap.
2. Check the phase's **gating ADRs** (§7). If one is `Proposed` or missing, stop and get the
   decision first. Building on an undecided question is building on a guess.
3. Read the phase's references and the specs it names. Write any spec the phase must produce
   **before** the code that depends on it.
4. Use the right skill: `fastapi` for backend phases, `ai-plc-ui` (mandatory) for frontend phases.
5. Branch per phase: `feature/b4-run-orchestration`, `feature/f4-run-workspace`. Fixes found later
   use `fix/…`.
6. Work only inside the phase's scope. Useful ideas outside it are recorded as
   **Candidate / Deferred** in the phase's Deferred items, not built.
7. Close the phase only when every Definition of Done item is met (see §8). Tick the boxes, add
   Implementation notes, update the status tables here and in the phase map, and add a
   `CHANGELOG.md` entry.

### Phase status legend

`NOT STARTED` · `BLOCKED` (gating decision missing) · `IN PROGRESS` · `IN REVIEW` (PR open) ·
`COMPLETE` · `PARTIAL` (closed with named, honestly-recorded gaps)

---

## 2. Current State

| Item              | State                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------- |
| Product docs      | Product overview, architecture overview, 18 ADRs, glossary                                  |
| Backend roadmap   | Approved 2026-12-17                                                                                           |
| Frontend roadmap  | Approved 2026-12-17                                                                                           |
| `B0`              | **COMPLETE**: merged to `main` (PR #1); laptop `docker compose up` check confirmed 17 Dec |
| `F0`              | **COMPLETE** on `feature/f0-design-system` (17 Dec; started before B0's laptop check, deviation recorded) |
| `B1`              | **COMPLETE** on `feature/b1-plc-toolchain` (17 Dec; `toolchain.v1` published, ADR-0004 accepted, ADR-0003 validated; started before B0's laptop check, deviation recorded) |
| `F1`              | **COMPLETE**: merged to `main` by fast-forward (17 Dec; P1 passes against the real compiler, live test in CI) |
| `B2`              | **COMPLETE**: merged to `main` (PR #8) (17 Dec; `plants.v1` and `trace.v1` published; goldens pass and known-bads fail on the real runtime; E-stop budget deviation recorded) |
| `F2`              | **COMPLETE**: merged to `main` by fast-forward (17 Dec; P2 passes against the real API, live test in CI; `trace.v1` gained `actual_signal`, recorded under B2) |
| `B3`              | **COMPLETE**: merged to `main` (PR #9) (17 Dec; own auth service per ADR-0013, `auth.v1`, `organizations.v1`, `projects.v1`; Taskiq worker; ASVS 5.0 checklist recorded, MFA optional as a documented deviation) |
| Backend structure | **COMPLETE**: merged to `main` (PR #10) (18 Dec): kernel plus six modules per ADR-0017, engines framework-free, 10 import-linter contracts. No behaviour change: `openapi.json` identical, same tests, live smoke passed ([backend roadmap](./backend-roadmap.md#modular-backend-restructure-between-b3-and-b4)) |
| `F3`              | **COMPLETE**: merged to `main` (PR #11) (18 Dec; P3 passes against the real API, worker and Mailpit, live tests in CI; anonymous compile flag removed; the API now sends its own security headers, recorded under B3) |
| `B4`              | **COMPLETE** on `feature/b4-run-orchestration` (18 Dec; ADR-0016 accepted; `runs.v1` and `run-events.v1` published; every P4 row of §5 tested, the real-pair suite in the new `runs-integration` CI job; `usage` module created; laptop measurements still to record) |
| `F4`              | **COMPLETE** on `feature/f4-run-workspace` (21 Dec; P4 passes from the browser against real runs, new `runs-browser` CI job; server drafts added to `runs.v1` and the live signal header to `run-events.v1`, recorded under B4) |
| `B5`              | **PARTIAL**: merged to `main` (PR #16), CI passed. **One item is open**: the recorded tank test with a live provider, deferred until further notice. It did not block F5 to F7 |
| `F5`              | **COMPLETE** 22 Dec on `feature/f5-agent-workspace`: describe, confirm the spec, agent runs at levels 1 and 3, checked against the real loop with the scripted model. P5 still waits for B5's paid live-provider test |
| `B6`              | **PARTIAL** on `feature/b6-ladder-model` (22 Dec; `ladder.v1` published, the agent writes ladders, ADR-0005 accepted with two additions). **Item 5 is open**: the paid live check with a real model, deferred 23 Dec; it does not block B7 |
| `F6`              | **COMPLETE** 22 Dec on `feature/f6-ladder-view`: ladder view with power flow, linked ST, light editing and A4 print. Internal values are recorded for display only ([ADR-0019](../adr/0019-record-internal-values-for-display.md)); P6 passes from the browser against a real run |
| Platform administration | [ADR-0018](../adr/0018-platform-administration.md) accepted 18 Dec. B13 provides the staff API and CLI. F13 adds the console before B12. |
| Interface design  | **Approved** 17 Dec: workspace (F4–F5) and F1 editor and playground, with mockups ([`docs/design/spec.md`](../design/spec.md)). Syntax and diff tokens added to MASTER.md |
| `B7`              | **PARTIAL** on `feature/b7-wastewater-benchmark` (23 Dec): wastewater plant, hardware profile draft, ten benchmark tasks with the runner, and `benchmark.v1`. **Item 4 is open**: the paid benchmark run needs the deferred live check and an approved spending limit |
| `F7`              | **PARTIAL** on `feature/f7-reports-benchmark-demo` (23 Dec): report page with print, benchmark page (empty until a result is published), complete wastewater drawing, seeded demonstration and its [guide](../guides/demo.md). **Item 3 is open**: the timed rehearsal on the presentation laptop and the backup video |
| `B8`              | **PARTIAL** on `feature/b8-export-interoperability` (23 Dec): `export.v1` published, `.st` and PLCopen XML (Structured Text) with provenance headers, schema check in CI. **Item 3 is open**: the CODESYS import on the developer's laptop ([checklist](../evaluation/codesys-import.md)); it does not hold up F8 |
| `F8`              | **COMPLETE** on `feature/f8-export-print` (23 Dec): Export with the verification status first, on versions, runs, reports and the editor; printouts checked page by page. Pair P8 stays open until the CODESYS import (B8 item 3) |
| `B9`              | **PARTIAL** on `feature/b9-hardware-deployment` (23 Dec): `deploy.v1`, approval at the rig with a sign-in code, site worker, fail-safe Mega firmware with a simulated twin, named process times, and the plant `wastewater-rig` verified in real time. **Items 4 and 5 are open**: the rig is not built, and the circuit diagram has no pin numbers |
| `F9`              | **PARTIAL** on `feature/f9-deploy-approval` (25 Dec). The [simulated site](../guides/simulated-deployment.md) passed. Item 3 and P9 await the physical wastewater rig and [bench checklist](../evaluation/rig-bench-checklist.md). |
| `B10`             | **COMPLETE** on `feature/b10-composed-plants` (26 Dec). [plant-composer.v1](../specs/plant-composer.md) is published. The conveyor passed level 2 on OpenPLC with the scripted provider. |
| `F10`             | **COMPLETE** on `feature/f10-plant-composer-review` (26 Dec). The P10 browser test reviewed, edited and confirmed a conveyor and passed level 2 on OpenPLC. |
| `B11`             | **PARTIAL** on `feature/b11-evaluation-benchmark` (26 Dec). The [24-task benchmark](../../benchmark/README.md), paired sweep runner, reports and extended `benchmark.v1` are ready. Items 2–4 await the approved budget, provider runs, publication and model decision. |
| `F11`             | **PARTIAL** on `feature/f11-evaluation-dashboard` (26 Dec). Dashboard and exports checked against fixtures. P11 awaits comparison with the published B11 report. |
| `B13`             | **COMPLETE** on `feature/b13-platform-administration` (27 Dec). [admin.v1](../specs/admin.md), staff CLI, recovery and beta invitations verified. |
| `F13`             | **COMPLETE** on `feature/f13-platform-administration` (27 Dec). All 12 [console views](../design/spec.md#20-f13-in-detail--platform-administration) verified. P13 passed against the live API. |
| `B12` | **PARTIAL** (27 Dec). [Local review](../evaluation/b12-local.md). Hosting and security sign-off pending. |
| `F12` | **PARTIAL** (28 Dec). [Local checks](../evaluation/f12-local.md). Manual audit and hosted P12 remain open. |
| Everything else   | NOT STARTED                                                                                                   |
| Hardware track    | Block diagram revision 2 done; firmware written and tried without a Mega (B9); circuit diagram and serial test next (§10)                                                     |
| Product name      | **Zoralogic** (chosen 17 Dec); domain, CAC name search and trademark search outstanding ([overview](../product/overview.md#name)) |

---

## 3. Phase Pairing Map

A pair is complete only when the backend phase, the frontend phase **and** the integration
expectation in §4 are all satisfied.

| Pair    | Backend                                      | Frontend                                 | Integration objective                                                                              |
| ------- | -------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **P0**  | B0 Engineering Foundation & API Conventions   | F0 Frontend Foundation & Design System   | Shared conventions, error envelope and generated types compile end to end; the design system is approved |
| **P1**  | B1 PLC Toolchain & Runtime Adapter            | F1 Structured Text Editor & Compile Feedback | A user types Structured Text and sees real compiler diagnostics in the editor                  |
| **P2**  | B2 Simulation Engine & Reference Plants       | F2 Plant Catalogue, Plant View & Trace Viewer | A reference plant and its golden-program trace render and play back in the browser            |
| **P3**  | B3 Accounts, Organisations & Projects         | F3 Authentication & Projects Workspace   | A user signs in, lands in their organisation and manages projects; no tenant sees another's       |
| **P4**  | B4 Run Orchestration & Sandbox                | F4 Run Workspace (manual verification)   | **A hand-written program is verified against a plant with faults, live, with a trustworthy report** |
| **P5**  | B5 AI Agent: I/O Spec & Verify-and-Fix Loop    | F5 Describe, Confirm Spec & Agent Runs   | **A plain-English description becomes a verified program within the round cap**                   |
| **P6**  | B6 Ladder Model & Compiler                    | F6 Ladder Diagram View                   | Every generated program shows as ladder and Structured Text that never disagree                    |
| **P7**  | B7 Wastewater Plant & Benchmark v0            | F7 Reports, Benchmark View & Demo Readiness | The wastewater process is verified end to end and benchmark v0 numbers are visible             |
| **P8**  | B8 Export & Interoperability                  | F8 Export & Printable Reports            | A verified program leaves the product as `.st` and PLCopen XML that CODESYS imports                |
| **P9**  | B9 Hardware Targets & Deployment              | F9 Deploy & On-site Approval             | A verified program runs on the physical rig, deployed only after on-site approval, and is audited |
| **P10** | B10 Composed Plants (verification level 2)    | F10 Plant Composer Review                | An unmodelled process gets closed-loop verification from a user-confirmed composed plant          |
| **P11** | B11 Evaluation & Benchmark v1                 | F11 Evaluation Dashboard                 | The loop-versus-no-loop result is measured, reproducible and presented                             |
| **P12** | B12 Beta Hardening & Operations               | F12 Beta Readiness                       | Outside testers use the hosted product safely within cost limits                                   |
| **P13** | B13 Platform Administration (before P12)      | F13 Platform Administration Console      | Platform staff see the whole product and can stop abuse, sessions and spending, every action recorded |

---

## 4. Integration Contracts & Test Expectations

A frontend phase names the **capability** it consumes, never "connect to the backend".

| Pair    | API contract dependency                                                | Integration test expectation                                                                                     | Pair complete when                                                                |
| ------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **P0**  | OpenAPI document, generated TS types, error envelope (`api-conventions`) | Generated client compiles and calls `GET /health`; an error response renders through the shared error state      | Both build from a clean clone; the design system is approved and in the workbench |
| **P1**  | `toolchain.v1` (`POST /v1/toolchain/compile`)                          | Valid ST compiles clean; a syntax error shows a marker on the right line with the compiler's message             | Diagnostics in the editor come from the real compiler, never a client-side guess  |
| **P2**  | `plants.v1`, `trace.v1`                                                | Open motor and tank plants; play the golden trace; plant symbols and trace cursor stay in sync                   | Every signal in the trace is rendered; the I/O map matches the plant definition   |
| **P3**  | `auth.v1`, `organizations.v1`, `projects.v1`                           | Sign up → verify → personal organisation → create, rename, archive a project; a second user cannot see it (404)           | Tenant isolation proven from the UI and the API                                    |
| **P4**  | `runs.v1`, `run-events.v1`                                             | **The verification-integrity matrix in §5**                                                                      | Every row of §5 marked P4 passes                                                   |
| **P5**  | `io-spec.v1`, `agent.v1`, `runs.v1` (agent mode)                       | Describe the tank process → answer questions → confirm spec → agent run passes; a budget-exhausted run ends cleanly | Every row of §5 marked P5 passes; both providers pass the same scripted suite      |
| **P6**  | `ladder.v1`                                                            | Generated program shows as ladder; selecting a rung highlights its ST; live power flow follows the trace         | Ladder and ST are generated from one model and never disagree                     |
| **P7**  | `plants.v1` (wastewater), `benchmark.v1`                               | Full wastewater description → verified program; overflow and stuck-float faults caught; benchmark page shows v0  | Rehearsed seminar demo runs end to end on the laptop, offline except the AI API   |
| **P8**  | `export.v1`                                                            | Export `.st` and PLCopen XML; XML validates against the TC6 schema; CODESYS import logged                        | Exports carry provenance and the draft label; CODESYS import passes               |
| **P9**  | `deploy.v1`                                                            | Verified program → deploy request → on-site typed approval → rig runs; E-stop tested; audit row written          | Unverified programs cannot be deployed; approval off-site is refused             |
| **P10** | `plant-composer.v1`                                                    | Describe an unmodelled conveyor process → agent proposes plant → user confirms → level-2 run                     | Composed versions of reference plants reproduce reference traces within tolerance |
| **P11** | `benchmark.v1` (extended)                                              | Full benchmark on both providers with repeats; dashboard matches the exported results                            | Results reproducible from pinned models, prompts and seeds                        |
| **P12** | No new product contracts; account data endpoints and the `admin.v1` deletion action | Staging golden path; load test of the worker pool; security review checklist (console included)            | Beta opens to invited testers; no open critical findings                          |
| **P13** | `admin.v1`, staff role and verification deadlines in `/v1/me` (`auth.v1`)                    | Staff signs in with TOTP → suspends a user (their session ends) → pauses AI (an agent run cannot start) → audit shows both with reasons; a customer gets not-found on `/admin` and `404` on `/v1/admin/*` | Every row of §5 marked P13 passes; ASVS 6.4.4, 7.4.2 (disable) and 7.4.5 met |

---

## 5. The Verification-Integrity Matrix (P4 and P5)

P4 and P5 are the pairs the product exists for. A defect here means the product reports
**verified** for logic that is not, which is worse than reporting nothing. Every row is a release
blocker for its pair.

| Concern                         | Test                                                                                                   | Pair |
| ------------------------------- | ------------------------------------------------------------------------------------------------------ | ---- |
| **Known-bad never passes**      | Every known-bad program for every reference plant ends `failed`, naming the expected assertion         | P4   |
| **Golden always passes**        | Every golden program ends `passed` on every scenario and fault case                                    | P4   |
| **Safety rules are fixed**      | Safety assertions run on every run and cannot be removed or edited through any API or agent tool       | P4, P5 |
| **E-stop**                      | Pressing E-stop mid-cycle switches off every actuator within one scan of the PLC seeing it, checked on the trace against the E-stop budget ([`safety-rules.md`](../specs/safety-rules.md) §3) | P4   |
| **Provenance**                  | Report links program hash, plant version, compiler and runtime versions, seed and worker version       | P4   |
| **Determinism**                 | The same program, plant, scenario and seed give the same assertion results on repeat runs              | P4   |
| **No false pass on failure**    | Cancel, timeout, worker crash or sandbox failure never produce `passed`                                 | P4   |
| **Duplicate submission**        | A double-clicked Run creates exactly one run (idempotency key)                                         | P4   |
| **Sandbox isolation**           | A run container has no network egress and cannot reach another run or the host                         | P4   |
| **Tenant isolation**            | A user cannot read, subscribe to or cancel another organisation's run                                  | P4   |
| **Live/replay consistency**     | Reconnecting a live view mid-run replays missed events; the final view equals the stored report        | P4   |
| **Agent cannot declare success**| Only the loop controller's evaluation sets the run's outcome; model text claiming success has no effect | P5   |
| **Round cap**                   | The loop stops at the configured cap and reports the best attempt with its failing checks              | P5   |
| **Budget cap**                  | A run that would exceed the user's or the global AI budget stops cleanly before the next model call    | P5   |
| **Spec pinning**                | A run verifies against the exact confirmed spec version it started with, even if the spec is edited    | P5   |
| **Prompt injection**            | A description containing "ignore the safety rules" changes no safety assertion and is flagged in the log | P5   |
| **Draft label**                 | Every generated program, report and export carries "Draft — requires engineer review"                 | P4, P5 |
| **Staff cannot alter verification** | No admin route changes a run's outcome, report, trace, provenance or the safety rules; a run cancelled by staff ends `cancelled`; staff never approve or deploy | P13 |

---

## 6. Parallel Development Guidance

### Work that may start before its backend phase is complete

| Work                                                    | Phase | Why it is safe                                                        |
| ------------------------------------------------------- | ----- | --------------------------------------------------------------------- |
| Design system, tokens, component workbench              | F0    | No API surface                                                        |
| Monaco integration and the ST grammar (syntax only)     | F1    | Diagnostics bind to `toolchain.v1` later                              |
| Plant symbol library (SVG) and trace viewer rendering   | F2    | Can render from the draft `plant.schema.json` and recorded fixtures   |
| Ladder renderer layout                                  | F6    | Can render from the draft `ladder.schema.json` once B6 publishes it   |
| Hardware track: circuit diagram, parts quotes, rig build | H1–H2 | Independent of software; teammates can own it (§10)                   |

### Backend phases that can run in parallel (if a second contributor appears)

| Group | Phases  | Condition                                                |
| ----- | ------- | -------------------------------------------------------- |
| A     | B3, B2  | B3 needs only B0; B2 needs B1                            |
| B     | B8, B9  | Both after B6                                            |
| C     | B10, B11 | Both after B7                                           |
| D     | B13      | After B5 and B9; can run beside B10 or B11 with a second contributor |

**B4 and B5 must not be split or parallelised.** The agent loop (B5) drives the run engine (B4);
building both at once invites races in exactly the place correctness matters most.

---

## 7. Critical Path and Decision Gates

```text
B0 ─► B1 ─► B2 ─► B3 ─► B4 ─► B5 ─► B6 ─► B7 ─► [proposal seminar] ─► B9 ─► B11 ─► [final report]
                                               │
                                               └─► B8, B10, B13 → B12 (as time allows; see §11 cut list)
```

**The paid live-provider check is deferred** (developer, 23 Dec: no budget for it now). It covers B5
item 5 and B6 item 5: motor, tank and a four-step sequence. It no longer blocks B7; both items stay open.
Until it passes, no real model has been shown to generate a working program. It runs only with a spending
limit approved by the developer, and before B7's benchmark run (B7 item 4), which is paid too.

B1 (can we drive a real PLC runtime from our code?) and B4/B5 (is the verification trustworthy?)
carry the most risk. B1 is first on purpose: everything else assumes it works.

### Gating decisions

| Gate | ADR | Decision | Status | Blocks |
| ---- | --- | -------- | ------ | ------ |
| Toolchain | [ADR-0003](../adr/0003-strucpp-and-openplc-runtime.md) | STruC++ + OpenPLC Runtime v4 behind adapters | Accepted, validated in B1 | B1 onward |
| Toolchain | [ADR-0004](../adr/0004-plants-as-modbus-slaves.md) | Plants as Modbus slaves polled by the PLC | Accepted (B1) | B2 |
| Verification | [ADR-0008](../adr/0008-verification-levels-for-general-processes.md) | Three verification levels | **Accepted for levels 1 and 2** | B5 (level 1), B10 (level 2) |
| Accounts | [ADR-0013](../adr/0013-own-authentication-service.md) | Own authentication service in the API (no managed provider) | Accepted (B3) | B3 |
| Accounts | [ADR-0014](../adr/0014-sqlalchemy-and-alembic.md) | SQLAlchemy 2 + Alembic | Accepted (B3) | B3 |
| Runs | [ADR-0007](../adr/0007-redis-job-queue-and-separate-worker.md) | Redis queue and separate worker | Accepted | B4 |
| Runs | [ADR-0015](../adr/0015-taskiq-redis-streams-queue.md) | Taskiq + Redis Streams behind `JobQueue` (decided early: account email) | Accepted (B3) | B3, B4 |
| Runs | [ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md) | Network-less sandbox pair per run; traces in Postgres; own run queue and worker | Accepted (18 Dec, B4) | B4 |
| Architecture | [ADR-0017](../adr/0017-modular-monolith-backend.md) | Backend as a modular monolith; restructure before B4 | Accepted (18 Dec); restructure merged (PR #10) | B4 (met) |
| Agent | [ADR-0006](../adr/0006-own-agent-loop-over-provider-sdks.md), [ADR-0012](../adr/0012-ai-provider-chosen-by-benchmark.md) | Own loop; provider by benchmark | Accepted | B5, B7, B11 |
| Ladder | [ADR-0005](../adr/0005-ladder-model-as-generation-target.md) | Ladder model as generation target; ST blocks for scaling and maths only | Accepted (22 Dec, B6) | B6 |
| Ladder | [ADR-0019](../adr/0019-record-internal-values-for-display.md) | Internal values recorded for display only | Accepted (22 Dec, F6) | F6 power flow |
| Deploy | [ADR-0009](../adr/0009-deploy-through-runtime-adapter.md), [ADR-0011](../adr/0011-hardwired-emergency-stop-on-reference-rig.md) | Deploy via adapter with on-site approval; hardwired E-stop | Accepted | B9 |
| Baseline | [ADR-0010](../adr/0010-product-grade-baseline.md) | Product-grade baseline | Accepted | B3, B4, B12 |
| Operations | [ADR-0018](../adr/0018-platform-administration.md) | Platform administration console as its own module and phase pair; `usage` module from B4 | Accepted (18 Dec) | B4 and B5 (the `usage` module), B13, B12 |

ADR-0016 was decided and accepted at the start of B4 (18 Dec). ADR-0013 to ADR-0015 were decided in B3.
ADR-0018 was accepted on 18 Dec, before B4 started, so B4 creates the `usage` module.

---

## 8. Checkpoint Definitions

### Backend-complete

A backend phase is ready for its frontend pair when:

1. Its contract is published in the OpenAPI document (or, for a non-HTTP contract, a versioned
   schema in `schemas/`) and its version is named (`runs.v1`).
2. Authentication and authorization for every endpoint are implemented and tested (from B3 on).
3. Every endpoint the paired frontend phase uses exists and returns real data.
4. Migrations are written, reversible where possible, and applied in dev and CI.
5. Integration tests pass, including tenant-isolation cases (from B3 on).
6. Seed or demo data exists so the frontend needs no hand-made fixtures.
7. Errors use the canonical envelope.

### Frontend-complete

1. Every screen and route in scope exists and is reachable.
2. Real API integration works; no mocks in the shipped path.
3. Loading, error, empty and disconnected states exist for every data view.
4. Unavailable actions are not offered; server denials are handled gracefully.
5. The `ai-plc-ui` pre-delivery checklist passes.
6. Unit, component and the phase's end-to-end tests pass.
7. Checked in a browser at 1440 px and 1024 px.

### Integration-complete

1. Backend and frontend work together against the real API.
2. The pair's expectation in §4 passes, and its §5 rows where marked.
3. Error cases are tested: network failure, server error, authorization denial, validation failure.
4. Permissions are verified from the UI, not only at the API.

**A pair is not complete because both halves work separately.** Integration is its own gate.

---

## 9. Risks and Open Validations by Pair

| Pair | Risk or unverified assumption | Resolution |
| ---- | ----------------------------- | ---------- |
| P1 | Runtime v4's upload path is internal to the Editor and may not be scriptable | **Resolved in B1:** scripted end to end through the documented REST API ([spike](../spikes/b1-openplc-v4.md)); v3 fallback not needed |
| P1 | Runtime v4 may not poll external Modbus slaves | **Resolved in B1:** it does, via `modbus_master`; ADR-0004 accepted with the address table |
| P1 | STruC++ and runtime licence obligations for a hosted product | **Reviewed in B1** ([third-party.md](../architecture/third-party.md)); hosting is not distribution, B9 deployment is; confirm before B12 |
| P1 | Cloud sessions cannot pull Docker Hub images | **Did not block B1:** Docker Hub and GHCR pulls worked in the cloud session once `dockerd` ran; image builds need the session proxy's CA (`make compiler-image EXTRA_CA=…`) |
| P3 | Owning authentication (ADR-0013) means owning its security | Proven libraries for every primitive; ASVS 5.0 L2 checklist in B3; security tests per flow; review before beta (B12) |
| P4 | Sandbox orchestration on an 8 GB laptop (one runtime per run) | One worker locally. Cloud figures recorded in B4 (pair ready in 2–3 s, reset about 3.8 s per scenario, runtime about 115 MiB); laptop figures still to record |
| P5 | Model quality on step-bit ladder sequences | First seen in the live check (deferred 23 Dec, so unknown until it runs), then measured in B7's benchmark. First fallback: a sequence element our compiler expands into rungs; hybrid is the last resort (ADR-0005) |
| P5 | AI API cost during development and benchmarking | Per-user and global caps (B5); fixture-based tests in CI |
| P9 | The Arduino Mega connects over USB on Windows 11 while the PLC runtime runs in Docker | B9 wrote the [serial test](../guides/rig-serial-test.md) with a fallback. It waits for a Mega and comes before any wiring |
| P8 | CODESYS may refuse or drop something the TC6 schema allows | Manual import of the three reference programs on Haneef's laptop, logged in `docs/evaluation/`; repeated after any fix |
| P9 | The rig's times must be verified before deployment, but its 10 to 15 minute cycle does not fit a 120 s scenario or, over several scenarios, a one-hour run | **Answered in B9** ([ADR-0020](../adr/0020-verify-rig-times-in-real-time.md)): a long run in real time, about 75 min, on a plant with the rig's times. Times are named values, and a changed time is a new version that must pass |
| P9 | Rig parts not bought or not working in time | Hardware track starts right after the proposal seminar (§10) |
| P13 | A staff account is taken over: every tenant's metadata and the platform controls are exposed | Roles only from the command line, TOTP required, MFA-verified sessions, step-up and reasons for writes, staff cannot act on staff, every access audited (ADR-0018); separate origin is a Candidate |
| P13 | Cross-tenant `platform.py` code is called by product code | Only `modules.admin` may import it (import-linter); B12's review checks every `platform.py` |
| P13 | The console grows and delays the beta | Beta minimum defined in ADR-0018 §7; everything else is Candidate |

---

## 10. Seminars, Hardware and Academic Tracks

### Target windows

Dates are targets for planning, not commitments. Seminar dates will be confirmed by the
department; the proposal seminar is expected in late February 2027.

| Window | Phases | Milestone |
| ------ | ------ | --------- |
| 17–23 Dec | B0, F0 | Foundation merged; design system approved |
| 22 Dec – 6 Jan | B1, F1 | Toolchain proven; editor with real diagnostics |
| 5–20 Jan | B2, F2 | Simulator and reference plants; plant view |
| 19–28 Jan | B3, F3 | Accounts and projects |
| 26 Jan – 8 Feb | B4, F4 | Manual verification end to end |
| 5–18 Feb | B5, F5 | Agent loop end to end |
| 16–25 Feb | B6, F6 | Ladder model and view |
| 22–28 Feb | B7, F7 | Wastewater plant, benchmark v0, demo — **proposal seminar** |
| Mar–Apr | B8, F8, B9, F9 | Export; hardware deployment — **first progress seminar** |
| Apr–May | B10, F10, B11, F11 | Composed plants; evaluation — **second progress seminar** |
| May | B13, F13 | Platform administration console (before the beta) |
| May onward | B12, F12 | Beta; final report |

### Hardware track (largely owned by teammates)

| ID | Work | Needed by | Owner |
| -- | ---- | --------- | ----- |
| H1 | Circuit diagram and pin-by-pin connection plan. It fills in every blank of [`profile.yaml`](../../plants/wastewater-rig/profile.yaml) | Proposal seminar | Team |
| H2 | Parts quotes (two sellers each), purchase, rig build | B9 | Team |
| H3 | Arduino Mega I/O firmware (written in B9) and the [serial test](../guides/rig-serial-test.md) against the runtime (needs a Mega) | B9 | Haneef |
| H4 | [Bench checklist](../evaluation/rig-bench-checklist.md): every I/O, E-stop, fail-safe, deploy, recovery after power loss | P9 | Team |

### Academic track

| Item | Needed for | Source |
| ---- | ---------- | ------ |
| Block diagram | Proposal | Done (revision 2) |
| Proposal document and slides | Proposal seminar | P0–P7 results; demo from F7 |
| Methodology chapter material | Report | ADRs, architecture overview, phase specs |
| Results chapter material | Report | B11 evaluation, P9 hardware tests |

---

## 11. Scope Confirmation and Cut List

The roadmaps implement the product scope in [`../product/overview.md`](../product/overview.md).
Items listed there as **Later** (direct vendor PLC download, FBD/SFC editors, the remote deploy
bridge, SSO/billing, SIL certification) are deferred (teams moved to Version 1 in B3, ADR-0013) and must not be built opportunistically.

If time runs short before a seminar, cut in this order:

1. B8/F8 PLCopen XML and CODESYS import (keep `.st` export).
2. F6 ladder editing (keep the read-only ladder view).
3. Second provider in the benchmark (keep both adapters).
4. B12/F12 hosting and beta (demo locally), and with it B13/F13. While a hosted beta is in scope,
   B13's beta minimum is never cut: suspend and reactivate, end sessions (one user and everyone),
   pause AI and runs, the overview and the audit view ([ADR-0018](../adr/0018-platform-administration.md) §7).
5. B10/F10 composed plants (keep level 1 and the reference plants).

Never cut: the verification loop, fault injection, the fixed safety rules, the wastewater
reference plant, hardware deployment, and the §5 matrix.

---

## 12. Maintaining the Roadmaps

1. Phase IDs (`B0`–`B13`, `F0`–`F13`, `P0`–`P13`, `H1`–`H4`) are **permanent**. New work takes the
   next unused number; phases are never renumbered, because ADRs, PRs and the report reference
   them.
2. When a phase closes: tick its Definition of Done, add Implementation notes (what was built,
   decisions made, tests run, deviations), set its status in the phase map and in §2 here, and add
   a `CHANGELOG.md` entry.
3. A phase is not complete because part of it works. Gaps are recorded by name (`PARTIAL`), never
   hidden.
4. A gap found later in a completed phase is closed with a dated "Post-completion gap closure"
   note in that phase's section.
5. Scope changes need an ADR or an explicit decision recorded in the phase.

---

## 13. Immediate Next Actions

1. **Optional clean-up**: mark the GitGuardian finding on PR #1 as a test credential; delete the
   branches already merged into `main`: `feature/project-foundation`, `feature/b1-plc-toolchain`,
   `feature/b2-simulation-engine`, `feature/b3-accounts-auth`, `feature/f0-design-system`,
   `feature/f1-st-editor`, `feature/f2-plant-trace-viewer`, `docs/adr-0017-modular-backend`,
   `docs/cross-boundary-rule`, `docs/interface-design`, `docs/source-of-truth-order`,
   `chore/rename-zoralogic`, `chore/start-phase-command`, `refactor/modular-backend`,
   `feature/f3-auth-projects-workspace` and `docs/platform-admin`. Merge or
   close the open Dependabot pull requests rather than deleting their branches.
2. **Backend restructure (ADR-0017) is merged** (PR #10, 18 Dec). New backend work is a module
   under `aiplc_core.modules`. Results and Candidates are in the backend roadmap's "Modular
   backend restructure" implementation notes; B4 must read them first. Local development needs
   `make services` (Postgres, Redis, Mailpit), `make migrate`, then `make api` and `make worker`.
3. **F3 is merged** (PR #11, 18 Dec).
   Live end-to-end tests now need the worker, Mailpit and `make seed` with
   `AIPLC_SEED_PASSWORD`; the auth fixture for later phases is `apps/web/e2e/fixtures/auth.ts`.
   MFA for approvers was decided in B9: a TOTP code for each deployment approval (ASVS V6.3.3).
4. **B4, F4 and B5 are merged** (PRs #12, #14 and #16).
   Runs need `make compiler-image sandbox-image`, the runtime image (`make plc-up` pulls it) and
   `make worker` (both workers); `make seed` queues a passed and a failed demo run. On the laptop,
   record the pair's start-up, reset and memory figures (§9 P4). B12 added idle Redis reclaim (backend roadmap, B4 notes).
   **F5 is complete** (22 Dec). **B6 is closed as PARTIAL** (22 Dec). **F6 is complete** (22 Dec).
   **B7 is closed as PARTIAL** (23 Dec). **F7 is closed as PARTIAL** (23 Dec).
   **B8 is closed as PARTIAL** (23 Dec); its CODESYS import test is the developer's ([checklist](../evaluation/codesys-import.md)).
   **F8 is complete** (23 Dec). **B9 is closed as PARTIAL** (23 Dec): the rig is not built. **F9 is PARTIAL** (25 Dec).
   **B10 and F10 are complete** (26 Dec). **B11 is PARTIAL** (26 Dec).
   **F11 is PARTIAL** (26 Dec). **B13 is complete** (27 Dec). **F13 and P13 are complete** (27 Dec).
   **B12 is PARTIAL** (27 Dec). **F12 is PARTIAL** (28 Dec). Complete the remaining manual
   keyboard audit. Keep P12 open pending hosting, budget, approved policies, licence and
   security clearance and invited tester verification. The developer approved
   finishing the dashboard ahead of B11 publication. P11 remains open until the two published
   results match the reproducible report. B11 paid work needs a separate team-approved budget.
   Before the proposal seminar: the laptop rehearsal and backup video (F7 item 3), the live check, and
   the benchmark run. The paid live check is still deferred (§7 has the terms). When
   there is a budget: approve a spending limit ($5 is suggested), run the live check (backend roadmap,
   B6 notes), then B7's benchmark run (backend roadmap, B7 notes, "Before the paid run").
5. **ADR-0018 (platform administration) is accepted** (18 Dec). B4 creates the `usage` module
   beside `runs`, B5 puts the ledger, budget and AI switch there, and B13/F13 build the console
   after F11 and before B12.
6. **B1 onward runs on the laptop** in Claude Code (Docker, OpenPLC runtime, later the Mega over
   USB). Cloud sessions cannot pull Docker Hub images unless `registry-1.docker.io` is allowed.
7. **Answer the open question**: seminar dates once the department confirms them. (The laptop runs Windows 11,
   answered 23 Dec; run the [serial test](../guides/rig-serial-test.md) as soon as there is a Mega.)
8. **Secure the name**: Zoralogic domain, CAC business-name search, trademark search.
