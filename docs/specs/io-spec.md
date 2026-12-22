# io-spec.v1 — confirmed process specification

The source of truth is [io-spec.schema.json](../../schemas/io-spec.schema.json).
A project has one collaborative draft, an ordered conversation and immutable snapshots.
The draft contains version 1, I/O (direction, type, address, polarity and output class
as in plants.v1), interlocks, named timer descriptions, sequence steps, assumptions,
open questions, scripted scenarios and process assertions. Each timer and step is a
plain-language string. Scenarios and assertions use the plants.v1 action and temporal
expression languages. See [the example](../../schemas/examples/io-spec/valid-start.json).

A draft may have unanswered questions. Confirmation requires all questions resolved,
at least one actuator, a BOOL E-stop, unique addresses and tags, valid interlocks,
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
