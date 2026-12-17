# Specifications

Contracts are written and reviewed before the code that depends on them. Prose specs live
here; machine-readable schemas live in [`/schemas`](../../schemas) and are referenced from
these documents.

| Spec | Defines | Needed by | Phase | Status |
| --- | --- | --- | --- | --- |
| [Product overview](../product/overview.md) | Users, scope, success criteria | Everyone | B0 | Done |
| `plant-format.md` + `schemas/plant.schema.json` | Plant definition: I/O map, components, state rules, operator actions, faults, assertions | Simulator, benchmark, agent | B2 | Planned |
| `trace-format.md` + `schemas/trace.schema.json` | Simulation trace format and provenance | Simulator, web | B2 | Planned |
| `agent-tools.md` | Each agent tool's inputs, outputs and errors | Agent, worker | B5 | Planned |
| `safety-rules.md` | Rules every generated program must obey, as fixed assertions | Agent, simulator | B2 | Planned |
| `io-spec.md` + `schemas/io-spec.schema.json` | The structured I/O specification confirmed by the user | Agent, web, API | B5 | Planned |
| [`api-conventions.md`](api-conventions.md) + `apps/api/openapi.json` | Error envelope, request ids, idempotency, pagination; REST and WebSocket contracts | Web, API | B0 | Accepted |
| [`toolchain.md`](toolchain.md) + `apps/api/openapi.json` | `toolchain.v1`: compile ST and return compiler diagnostics; pinned toolchain versions | Web (F1), API | B1 | Accepted |
| `ladder-model.md` + `schemas/ladder.schema.json` | Ladder elements, addressing, naming rules | Agent, compiler, renderer | B6 | Planned |
| `benchmark.md` | Task format, scoring rules, reporting | Evaluation | B7 | Planned |
| `deploy-protocol.md` + `schemas/target-profile.schema.json` | Target profiles, deploy request, approval, audit record | API, worker, web | B9 | Planned |

## Writing a spec

- State the purpose, the data shapes (with the schema as the source of truth), invariants,
  error cases and examples.
- Version schemas with a `version` field; breaking changes bump the major version and need an
  ADR.
- Every schema has positive and negative example files that run in CI.
