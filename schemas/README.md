# Schemas

JSON Schemas (draft 2020-12) shared by the Python services and the web app. They are the
source of truth for the data they describe; Pydantic models and TypeScript types are checked
against or generated from them.

| Schema | Describes | Phase |
| --- | --- | --- |
| [`plant.schema.json`](plant.schema.json) | Plant definitions ([spec](../docs/specs/plant-format.md)) | B2 (v1) |
| `io-spec.schema.json` | User-confirmed I/O specification | B5 |
| [`trace.schema.json`](trace.schema.json) | Simulation traces ([spec](../docs/specs/trace-format.md)) | B2 (v1) |
| [`run-event.schema.json`](run-event.schema.json) | One live run event ([spec](../docs/specs/run-events.md)) | B4 (v1) |
| [`sandbox-message.schema.json`](sandbox-message.schema.json) | One line of the internal sandbox protocol ([spec](../docs/specs/sandbox-protocol.md)) | B4 (v1) |
| [`ladder.schema.json`](ladder.schema.json) | Ladder models ([spec](../docs/specs/ladder-model.md)) | B6 (v1) |
| [`benchmark-task.schema.json`](benchmark-task.schema.json) | One benchmark task ([spec](../docs/specs/benchmark.md)) | B7 (v1) |
| [`target-profile.schema.json`](target-profile.schema.json) | One controller's I/O board: the pin of each tag ([spec](../docs/specs/deploy-protocol.md)) | B9 (v1) |

Each schema has valid and invalid example files under `schemas/examples/` that run in CI.
