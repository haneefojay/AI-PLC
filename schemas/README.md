# Schemas

JSON Schemas (draft 2020-12) shared by the Python services and the web app. They are the
source of truth for the data they describe; Pydantic models and TypeScript types are checked
against or generated from them.

| Schema | Describes | Milestone |
| --- | --- | --- |
| `plant.schema.json` | Plant definitions | M2 |
| `io-spec.schema.json` | User-confirmed I/O specification | M3 |
| `ladder.schema.json` | Ladder model emitted by the agent | M5 |

Each schema has valid and invalid example files under `schemas/examples/` that run in CI.
