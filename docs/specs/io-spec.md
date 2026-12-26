# io-spec.v1 — confirmed process specification

The source of truth is [io-spec.schema.json](../../schemas/io-spec.schema.json).
A project has one collaborative draft, an ordered conversation and immutable snapshots.
The draft contains version 1, I/O (direction, type, address, polarity and output class
as in plants.v1), interlocks, named timer descriptions, sequence steps, assumptions,
open questions, scripted scenarios and process assertions. Each timer and step is a
plain-language string. Scenarios and assertions use the plants.v1 action and temporal
expression languages. See [the example](../../schemas/examples/io-spec/valid-start.json).

A draft may have unanswered questions. Confirmation requires all questions resolved,
at least one actuator, a BOOL E-stop, unique addresses and tags, no tag that is a reserved word
of the PLC language (added in B6: no program could declare it), valid interlocks,
and executable actions and checks. The server validates the component-free test bench
and derives one emergency stop exercise per E-stop input. The plant limit of 16
scenarios includes these exercises. A draft may contain at most 15 scripted
scenarios, or fewer when it declares multiple E-stops. A draft that leaves too
few slots is rejected before it is saved. Generated exercises use the first
unused IDs in the sequence `emergency-0`, `emergency-1`, … in input order.
User IDs and process assertion scopes are preserved. The extra exercises run
only the fixed rules from safety-rules.md.
A reference run requires the same I/O map and interlocks as the selected plant.
Confirmation never modifies an existing version. Subsequent edits affect only the draft.

## Project routes

Under `/v1/projects/{project_id}/spec`, apply projects.v1 membership, archive and
trusted-origin checks. Use the active organisation. Writes include the last observed
integer revision (initially zero). A stale revision or archived project returns 409,
an inaccessible project 404 and invalid input 422. Reload on conflict.

| Method | Input | Success |
| --- | --- | --- |
| GET | none | 200 with revision, draft or null, messages (role, text) and versions (id, spec) |
| PATCH | revision and full draft | 200 with updated state |
| POST /confirm | revision | 200 with immutable id and spec |
| POST /messages | revision and message (1–4000 characters) | 200 text/event-stream with typed JSON data |

For example, send `{"revision":0,"message":"Cycle the tank until STOP."}`.
Before streaming, HTTP errors (including stale revisions) use the standard
`application/json` error envelope. A successful 200 response is a `text/event-stream`
whose `data` fields are JSON objects conforming to the OpenAPI `Event` schema.
The stream carries a question or draft reply as text deltas and ends with a done event
with the new revision, or an error with a safe code. Reload with GET after interruption.
Only complete turns become part of the conversation. Limit the history to 40 turns.

## Reference plant (added in F5, 2026-12-22)

A reference run needs the plant's exact I/O map and interlocks (see above), and neither a model nor
an engineer should have to retype them. The chosen plant is therefore part of the draft.

- `POST /messages` and `PATCH` accept an optional `plant_id`. Omitted keeps the current choice,
  `null` means no plant (level 1), and a `plants.v1` id chooses that reference plant. An unknown
  plant is 404.
- While a plant is chosen the server **pins** its I/O and interlocks: the model receives them, and
  they replace whatever the model or the client sent before the draft is stored. Choosing a plant
  for an existing draft pins them at once. Checks and scripted scenarios that name a tag the plant
  does not have are left as they are and are refused on confirmation.
- The state and each version carry `plant_id` (a string or null). A confirmed version keeps the
  choice it was confirmed with. `POST /v1/runs` still takes its own `plant_id` and still refuses a
  plant whose map differs (422).
- A reference run judges the **plant's** scenarios and checks with the fixed safety rules. The
  process assertions of the spec are judged only in a level 1 run.

## Fields for the review screen (added in F5, 2026-12-22)

- Each message and each version carries `created_at` (UTC, from its time-ordered id).
- `GET /versions/{version_id}/bench` returns the level 1 test bench of a confirmed version in the
  `plants.v1` detail shape: I/O with IEC addresses, the scripted and the derived emergency stop
  scenarios, the process assertions and the fixed safety rules as applied. It has no components.
  An unknown version, or one of another project, is 404. It is read-only: nothing in it can be
  changed through any route.

For a confirmed composed plant, pass its exact plant_id as a query parameter to GET
/versions/{version_id}/bench. The response is that version's level 2 plant detail with
fixed safety rules. Omission returns the original scripted bench.
