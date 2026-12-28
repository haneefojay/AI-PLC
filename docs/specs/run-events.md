# `run-events.v1`: live progress of a run over WebSocket

- **Version:** 1 · **Status:** Accepted (2026-12-18; signal header fields added in F4) · **Phase:** B4 · **Consumed by:** web (F4)
- **Related:** [`runs.v1`](runs.md) · [`trace.v1`](trace-format.md) ·
  [API conventions](api-conventions.md) §8
- **Source of truth for shapes:** [`schemas/run-event.schema.json`](../../schemas/run-event.schema.json)
  (one event), with positive and negative examples in `schemas/examples/`.

The event stream shows a run as it happens: stage changes, scenarios, decimated live I/O,
assertion results and the end. **It is presentation only.** The run's outcome and report come
from the results stored at the end of the run (`GET /v1/runs/{id}` and `/report`). A client that
missed events, or never connected, loses nothing that matters to the verdict.

## 1. Connecting

`WS /v1/runs/{run_id}/events?after_seq=<n>` on the API's origin (the web app reaches it through
its `/api` rewrite, like every other endpoint).

- **Authentication.** The session cookie, checked on connect, as for HTTP.
- **Origin.** The handshake's `Origin` must be one of `AIPLC_TRUSTED_ORIGINS` (cross-site
  WebSocket hijacking). There is no exception for missing `Origin`.
- **Tenancy.** The run must belong to the session's active organisation, like `GET /v1/runs/{id}`.
- **Rejection.** The server accepts the socket, sends one `error` frame with the canonical
  envelope fields and closes:

| Close code | `error.code` | When |
| --- | --- | --- |
| 4401 | `unauthorized` | No valid session |
| 4403 | `forbidden` | Untrusted or missing `Origin` |
| 4403 | `policy_acceptance_required` | Current policy versions have not been accepted |
| 4404 | `not_found` | Unknown run, or another organisation's |
| 4422 | `validation_error` | `after_seq` is not an integer ≥ 0 |
| 1011 | `internal_error` / `service_unavailable` | Server or Redis failure; the client may reconnect |

The stream is server to client only. Messages from the client are ignored.

## 2. Replay and live

1. The server subscribes to the run's live channel.
2. It sends every stored event with `seq > after_seq` (default 0: everything), in order.
3. It then forwards live events, dropping any with a `seq` it already sent.
4. After it sends `completed`, it closes the socket with code `1000`. Connecting to a finished
   run replays the stored events and closes the same way. If the cursor is at or
   beyond the final sequence, the server closes with `1000` without sending a frame.
   Reaching the latest sequence of a run still in progress keeps the socket open.

Every event is stored before it is published, so steps 1 to 3 never lose an event in between.
A client reconnects with the last `seq` it processed and receives exactly the events it missed.

## 3. Envelope

Every event is a JSON object with:

| Field | Meaning |
| --- | --- |
| `type` | One of §4. |
| `seq` | Positive integer, starting at 1 and increasing by 1 per run. |
| `ts` | ISO 8601 UTC time the event was stored, with `Z`. |

The connection-level `error` frame of §1 has no `seq`: it is not part of the run's stream and is
never stored.

## 4. Event types

| `type` | Fields | When |
| --- | --- | --- |
| `stage_changed` | `status` (a `runs.v1` status) | Every status change, the terminal one included |
| `log` | `level` (`info`, `warning`, `error`), `message` | Human-readable progress ("Compiled with strucpp 1.0.0 in 1.1 s"); never internals |
| `scenario_started` | `scenario`, `index` (0-based), `total`, `faults`, `duration_ms`, `step_ms`, `signals` (`name`, `kind`, `type`, and from F4 `source`, `iec_location`, `unit`, `faulted`, `actual_signal`, in trace order) | Before each scenario runs |
| `io_sample` | `scenario`, `t_ms` (list), `values` (object: signal name → list, one value per `t_ms`) | About every 500 ms while a scenario runs |
| `internal_sample` | `scenario`, `t_ms` (list), `values` (object: name → list, with one value per `t_ms`, or a single value for all of them; after the scenario's first such event, a name that is left out did not change) | Ladder programs only, about every 500 ms while a scenario runs (F6, [`internal-values.v1`](internal-values.md)). Display only |
| `assertion_result` | `scenario`, `id`, `fixed`, `status`, `checks`, `failures` (as in `trace.v1`) | For every result, after the worker judges the scenario's stored trace |
| `scenario_finished` | `scenario`, `outcome` (`passed`, `failed`) | After a scenario's results are judged |
| `completed` | `status` (terminal), `failure_category` | Last event of every run |

`io_sample` carries the same signals and value types as the scenario's `trace.v1` signals,
decimated to at most 10 samples per second (every second sample at the reference plants'
50 ms step). A long run ([`runs.v1`](runs.md) §12) sends one sample per second, about every 2 s. It is for drawing, not judging: assertions are evaluated on the full stored trace.
New optional fields and new event types may be added; clients ignore what they do not know.

**Signal header (added in F4, 2026-12-18).** `scenario_started.signals[]` carries the same header
fields as the scenario's `trace.v1` signals (`source`, `iec_location`, `unit`, `faulted`,
`actual_signal`, [`trace-format.md`](trace-format.md) §3 and §7), so a live view draws the same
rows, addresses, units, fault marks and "should have read" lines as the stored trace without
working anything out from the plant's bindings. They are optional in the schema (additive to
`run-events.v1`); the B4 worker from this change always sends them.

## 5. Example

```json
{"type": "stage_changed", "seq": 1, "ts": "2026-12-18T15:00:01.120Z", "status": "compiling"}
{"type": "log", "seq": 2, "ts": "2026-12-18T15:00:02.310Z", "level": "info", "message": "Compiled with strucpp 1.0.0 in 1.2 s."}
{"type": "stage_changed", "seq": 3, "ts": "2026-12-18T15:00:02.320Z", "status": "simulating"}
{"type": "scenario_started", "seq": 4, "ts": "…", "scenario": "normal", "index": 0, "total": 3, "faults": [], "duration_ms": 20000, "step_ms": 50, "signals": [{"name": "START_PB", "kind": "input", "type": "BOOL", "source": "operator", "iec_location": "%IX0.0", "unit": null, "faulted": false, "actual_signal": null}]}
{"type": "io_sample", "seq": 5, "ts": "…", "scenario": "normal", "t_ms": [0, 100, 200, 300, 400], "values": {"START_PB": [false, false, false, false, false]}}
{"type": "assertion_result", "seq": 60, "ts": "…", "scenario": "normal", "id": "SR-ESTOP", "fixed": true, "status": "passed", "checks": 0, "failures": []}
{"type": "scenario_finished", "seq": 61, "ts": "…", "scenario": "normal", "outcome": "passed"}
{"type": "completed", "seq": 190, "ts": "…", "status": "passed", "failure_category": null}
```

## 6. Agent progress (B5)

The same stored sequence and replay rules apply across all rounds. Each of
`round_started`, `program_updated` (program_id), `tool_call` and `tool_result`
(tool name) includes a 1-based round number. Only the final decision emits completed.
