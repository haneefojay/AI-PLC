# Specifications

Contracts are written and reviewed before the code that depends on them. Prose specs live
here; machine-readable schemas live in [`/schemas`](../../schemas) and are referenced from
these documents.

| Spec | Defines | Needed by | Milestone | Status |
| --- | --- | --- | --- | --- |
| [Product overview](../product/overview.md) | Users, scope, success criteria | Everyone | M0 | Done |
| `plant-format.md` + `schemas/plant.schema.json` | Plant definition: I/O map, components, state rules, operator actions, faults, assertions | Simulator, benchmark, agent | M2 | Planned |
| `agent-tools.md` | Each agent tool's inputs, outputs and errors | Agent, worker | M3 | Planned |
| `safety-rules.md` | Rules every generated program must obey, as fixed assertions | Agent, simulator | M3 | Planned |
| `io-spec.md` + `schemas/io-spec.schema.json` | The structured I/O specification confirmed by the user | Agent, web, API | M3 | Planned |
| `api.md` (generated OpenAPI + WebSocket events) | REST and WebSocket contract | Web, API | M4 | Planned |
| `ladder-model.md` + `schemas/ladder.schema.json` | Ladder elements, addressing, naming rules | Agent, compiler, renderer | M5 | Planned |
| `benchmark.md` | Task format, scoring rules, reporting | Evaluation | M6 | Planned |
| `deploy-protocol.md` | Deploy request, approval, audit record | API, worker, web | M7 | Planned |

## Writing a spec

- State the purpose, the data shapes (with the schema as the source of truth), invariants,
  error cases and examples.
- Version schemas with a `version` field; breaking changes bump the major version and need an
  ADR.
- Every schema has positive and negative example files that run in CI.
