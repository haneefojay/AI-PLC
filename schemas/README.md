# Schemas

JSON Schemas (draft 2020-12) shared by the Python services and the web app. They are the
source of truth for the data they describe; Pydantic models and TypeScript types are checked
against or generated from them.

| Schema | Describes | Phase |
| --- | --- | --- |
| `plant.schema.json` | Plant definitions | B2 |
| `io-spec.schema.json` | User-confirmed I/O specification | B5 |
| `trace.schema.json` | Simulation traces | B2 |
| `ladder.schema.json` | Ladder model emitted by the agent | B6 |
| `target-profile.schema.json` | Hardware target profiles (tag-to-I/O map) | B9 |

Each schema has valid and invalid example files under `schemas/examples/` that run in CI.
