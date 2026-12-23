# Sandbox driver protocol (internal, version 1)

- **Version:** 1 · **Status:** Accepted (2026-12-18) · **Phase:** B4 · **Internal:** between the
  run worker and the sandbox driver; not part of the public API
- **Related:** [ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md) ·
  [`trace.v1`](trace-format.md) · [`run-events.v1`](run-events.md)
- **Source of truth for shapes:** [`schemas/sandbox-message.schema.json`](../../schemas/sandbox-message.schema.json)
  and the Pydantic models in `aiplc_simulator.driver.protocol`.

The run worker starts a sandbox pair per run: the **driver** container (`aiplc/sandbox`, trusted,
`--network none`) and the **runtime** container (pinned upstream image, untrusted) in the
driver's network namespace. The worker talks only to the driver, through the driver process's
standard streams.

## 1. Framing

- **stdin** (worker → driver) and **stdout** (driver → worker): UTF-8, one JSON object per line,
  `\n`-terminated. Every object has `type` and the protocol version `v` (`1`).
- **stderr**: the driver's structured logs, one JSON object per line. The worker relays them to
  its own log with the run id; they never reach users.
- **Line limits.** A worker → driver line is at most **4 MiB** (the job, with the compiled
  program). A driver → worker line is at most **1 MiB**. A longer line, invalid JSON, an unknown
  `type` or a message that fails validation is a protocol error: the reader stops, and the run
  ends `error` (`sandbox_error`).
- The driver writes nothing to stdout but protocol messages.

## 2. Worker → driver

### `job` (exactly one, first)

| Field | Meaning |
| --- | --- |
| `run_id` | For logs. |
| `plant` | The plant definition document (the parsed `plants.v1` definition, as loaded from `plant.yaml`). |
| `plant_version` | Its version hash; the driver recomputes it and refuses a mismatch (`error`, `plant_mismatch`). |
| `scenarios` | Scenario ids to run, in order. |
| `seed` | The seed for the plant's random generator. |
| `program` | `source` (the Structured Text, packaged as `program.st`), `sha256` (of the source; the driver checks it), `compiler` (`name`, `version`) and `files` (name → text): the compiler's output for the runtime (`CompiledProgram.files`). The driver packages it with the plant's Modbus device at `127.0.0.1:<modbus_port>`. |
| `runtime` | `url` (`https://127.0.0.1:8443`), `username`, `password`, `ca_pem` (the per-run certificate, used to verify the runtime's TLS), `image` (the pinned reference, for provenance). |
| `modbus_port` | The loopback port the plant listens on (`1502`). |
| `live` | `sample_every_steps` (2 at 50 ms) and `chunk_ms` (500): decimation and chunking of `samples`. |
| `watch` | Optional (F6). At most 512 internal values to record for display: `name`, `type` (`BOOL`, `INT`, `TIME`), and `array` and `element`, the variable's place in the compiler's debug map. Empty for ST programs. See [`internal-values.v1`](internal-values.md). |

### `stop`

Ends the run early: the driver stops the runtime and exits with status 0 after `done`. The worker
also kills both containers on cancel or timeout, so a driver that does not answer is never waited
for.

## 3. Driver → worker

| `type` | Fields | Meaning |
| --- | --- | --- |
| `ready` | `runtime_version` | The runtime answered and the per-run admin exists. |
| `scenario_started` | `scenario`, `index`, `total`, `faults`, `duration_ms`, `step_ms`, `signals` (`name`, `kind`, `type`) | Before each scenario's clock starts (after the runtime reset and upload). |
| `samples` | `scenario`, `t_ms`, `values` (name → list) | Live I/O, decimated and chunked as the job asked. Presentation only. |
| `internals` | `scenario`, `t_ms`, `values` (name → list) | Reads of the job's `watch` list, every read, about every 500 ms and before the scenario's first `trace_chunk`. Display only: missing or refused `internals` never end a run. |
| `trace_chunk` | `scenario`, `index` (0-based), `data` (a piece of the trace's canonical JSON, at most 512 KiB) | The scenario's trace, in order. |
| `trace_end` | `scenario`, `chunks`, `bytes`, `sha256` (of the whole canonical JSON) | The trace is complete. |
| `error` | `code` (`plant_mismatch`, `runtime_unavailable`, `build_failed`, `build_refused`, `plant_not_polled`, `runtime_error`, `internal`), `message`, `scenario` (or null) | The run cannot continue. The driver exits after it. `build_refused`: the runtime's own build reported an error in the program, and `message` is that error; every other failed build is `build_failed`. |
| `done` | none | Every scenario sent; the driver exits with status 0. |

The **canonical JSON** of a trace is `json.dumps(trace, sort_keys=True, separators=(",", ":"),
ensure_ascii=False)` of the `trace.v1` document, encoded as UTF-8. The worker reassembles the
chunks, checks `bytes` and `sha256`, rejects a trace over the `trace.v1` bound
(`trace-format.md` §6: 12,000 samples, or 24,000 on a plant with real process times, 200 signals) and validates it against `trace.v1`. Any
failure ends the run `error` (`trace_invalid`).

## 4. What the worker trusts

The driver is our code, but it shares a network namespace with the untrusted runtime and parses
its Modbus traffic. The worker therefore:

- **re-judges** every trace from its samples with `aiplc_simulator.evaluation` and stores its own
  results; a disagreement with the trace's results ends the run `error` (`trace_invalid`);
- checks that the trace's plant version, scenario, faults, seed and program hash are the ones it
  asked for;
- enforces the run's wall-clock limit itself.

## 5. Order of a run

```text
worker                                   driver
  │── job ───────────────────────────────►│  bootstrap runtime admin, verify TLS
  │◄──────────────────────────── ready ───│
  │                                        │  for each scenario:
  │◄─────────────────── scenario_started ─│    stop, upload, build, start
  │◄──────────────────────────── samples ─│    (every chunk_ms)
  │◄────── trace_chunk … trace_end ───────│
  │◄───────────────────────────── done ───│
```
