# Specifications

Contracts are written and reviewed before the code that depends on them. Prose specs live
here; machine-readable schemas live in [`/schemas`](../../schemas) and are referenced from
these documents.

| Spec | Defines | Needed by | Phase | Status |
| --- | --- | --- | --- | --- |
| [Account data](account-data.md) | Export, deletion, cancellation and versioned acceptance | F12 | B12 | Published |
| [Local operations](operations.md) | Recovery, monitoring and worker load | Operators | B12 | Local |
| [Product overview](../product/overview.md) | Users, scope, success criteria | Everyone | B0 | Done |
| [`plant-format.md`](plant-format.md) + `schemas/plant.schema.json` | Plant definition: I/O map, components, interlocks, operator scenarios, faults, assertion language, layout hints | Simulator, API, web, benchmark, agent | B2 | Accepted |
| [`trace-format.md`](trace-format.md) + `schemas/trace.schema.json` | Simulation trace format, provenance and trace equivalence | Simulator, API, web | B2 | Accepted |
| [agent-tools.md](agent-tools.md) | Each agent tool's inputs, outputs and errors | Agent, worker | B5 | Accepted |
| [`safety-rules.md`](safety-rules.md) | Rules every program must obey, as fixed assertions (E-stop budget, actuator scope) | Agent, simulator | B2 | Accepted |
| [io-spec.md](io-spec.md) + `schemas/io-spec.schema.json` | The structured I/O specification confirmed by the user | Agent, web, API | B5 | Accepted |
| [`api-conventions.md`](api-conventions.md) + `apps/api/openapi.json` | Error envelope, request ids, idempotency, pagination; REST and WebSocket contracts | Web, API | B0 | Accepted |
| [`toolchain.md`](toolchain.md) + `apps/api/openapi.json` | `toolchain.v1`: compile ST and return compiler diagnostics; pinned toolchain versions | Web (F1), API | B1 | Accepted |
| [`plant-composer.md`](plant-composer.md) | `plant-composer.v1` proposal, review, confirmation and level 2 runs | F10 | B10 | Published |
| [`plants.md`](plants.md) + `apps/api/openapi.json` | `plants.v1`: reference plant catalogue, definitions with the fixed safety rules applied, golden `trace.v1` traces | Web (F2), API | B2 | Accepted |
| [`auth.md`](auth.md) + `apps/api/openapi.json` | `auth.v1`: registration, sign-in, sessions, verification, reset, MFA, step-up, rate limits, audit events | Web (F3), API | B3 | Accepted |
| [`session-policy.md`](session-policy.md) | Session timeouts and why they are acceptable (ASVS 5.0 V7) | API, web, security review | B3 | Accepted |
| [`organizations.md`](organizations.md) + `apps/api/openapi.json` | `organizations.v1`: organisations, roles, members, invitations | Web (F3), API | B3 | Accepted |
| [`projects.md`](projects.md) + `apps/api/openapi.json` | `projects.v1`: projects in the active organisation, archive and restore | Web (F3), API | B3 | Accepted |
| [`runs.md`](runs.md) + `apps/api/openapi.json` | `runs.v1`: program versions, runs, lifecycle, idempotency, quotas, reports, traces | Web (F4), API, agent (B5) | B4 | Accepted |
| [`run-events.md`](run-events.md) + `schemas/run-event.schema.json` | `run-events.v1`: live run progress over WebSocket with replay | Web (F4), API | B4 | Accepted |
| [`sandbox-protocol.md`](sandbox-protocol.md) + `schemas/sandbox-message.schema.json` | Internal: the run worker's line protocol with the sandbox driver ([ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md)) | Worker, simulator | B4 | Accepted |
| [`ladder-model.md`](ladder-model.md) + `schemas/ladder.schema.json` + `apps/api/openapi.json` | `ladder.v1`: ladder elements, evaluation rules, validation, compilation to ST, source map | Agent, compiler, renderer (F6), export (B8) | B6 | Accepted |
| [`internal-values.md`](internal-values.md) + `apps/api/openapi.json` | `internal-values.v1`: what a ladder program held inside during a run, for display only ([ADR-0019](../adr/0019-record-internal-values-for-display.md)) | Web (F6), worker | F6 | Accepted |
| [`benchmark.md`](benchmark.md) + `schemas/benchmark-task.schema.json` + `apps/api/openapi.json` | `benchmark.v1`: benchmark tasks with a held-out scenario, stages, scoring, reports, published summaries | Evaluation, web (F7), API | B7 | Accepted |
| [`export.md`](export.md) + `apps/api/openapi.json` | `export.v1`: `.st` and PLCopen XML downloads, what they say about verification, and when there is no XML | Web (F8), API | B8 | Accepted |
| [`deploy-protocol.md`](deploy-protocol.md) + `schemas/target-profile.schema.json` + `apps/api/openapi.json` | `deploy.v1`: target profiles, deployment request, approval at the rig, stop, the I/O board's safe state, audit record ([ADR-0021](../adr/0021-deploy-on-site-with-a-fail-safe-board.md)) | Web (F9), API, worker, firmware | B9 | Accepted |
| `admin.md` + `apps/api/openapi.json` | `admin.v1`: platform staff roles and access checks, overview, users, organisations, runs, usage, switches, beta gate, audit ([ADR-0018](../adr/0018-platform-administration.md)) | Web (F13), API | B13 | Accepted |

## Writing a spec

- State the purpose, the data shapes (with the schema as the source of truth), invariants,
  error cases and examples.
- Version schemas with a `version` field; breaking changes bump the major version and need an
  ADR.
- Every schema has positive and negative example files that run in CI.
