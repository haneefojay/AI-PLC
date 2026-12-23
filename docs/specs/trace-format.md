# Simulation trace format (`trace.v1`)

- **Version:** 1 · **Status:** Accepted (2026-12-17) · **Phase:** B2 · **Consumed by:** API
  (`plants.v1` reference traces; run reports from B4), web (F2 trace viewer), agent (B5)
- **Source of truth for shapes:** [`schemas/trace.schema.json`](../../schemas/trace.schema.json)
- **Related:** [`plant-format.md`](plant-format.md), [`safety-rules.md`](safety-rules.md)

A trace records one scenario run: every input, output and plant state at every simulation step,
the operator actions and faults applied, the assertion results judged on it, and the provenance
needed to reproduce it. It is a JSON document.

## 1. Shape

```json
{
  "version": 1,
  "plant": { "id": "motor-start-stop", "version": "sha256:4be1…" },
  "scenario": "estop-mid-run",
  "faults": ["estop-mid-run"],
  "step_ms": 50,
  "duration_ms": 30000,
  "t_ms": [0, 50, 100, "…"],
  "signals": [
    {
      "name": "START_PB", "kind": "input", "type": "BOOL", "source": "operator",
      "iec_location": "%IX0.0", "unit": null, "faulted": false,
      "values": [false, false, "…"]
    },
    {
      "name": "LS_HIGH", "kind": "input", "type": "BOOL", "source": "plant",
      "iec_location": "%IX0.3", "unit": null, "faulted": true, "actual_signal": "LSH.active",
      "values": [false, false, "…"]
    },
    {
      "name": "M1.running", "kind": "state", "type": "BOOL", "source": "plant",
      "iec_location": null, "unit": null, "faulted": false,
      "values": [false, false, "…"]
    }
  ],
  "events": [
    { "t_ms": 2000, "type": "action", "signal": "START_PB", "value": true },
    { "t_ms": 2500, "type": "action", "signal": "START_PB", "value": false },
    { "t_ms": 12000, "type": "fault_on", "fault": "estop-mid-run" },
    { "t_ms": 16000, "type": "fault_off", "fault": "estop-mid-run" }
  ],
  "assertions": [
    {
      "id": "SR-ESTOP", "fixed": true, "text": "Pressing the E-stop switches off every actuator …",
      "expression": "after(ESTOP, within: 150ms) not MOTOR",
      "status": "passed", "checks": 1, "failures": []
    }
  ],
  "outcome": "passed",
  "provenance": {
    "plant_version": "sha256:4be1…",
    "program_sha256": "9f2c…",
    "compiler": { "name": "strucpp", "version": "1.0.0" },
    "runtime": { "version": "v4.4.1", "image": "ghcr.io/autonomy-logic/openplc-runtime:v4.4.1@sha256:…" },
    "simulator_version": "0.2.0",
    "seed": 0,
    "timing": { "step_ms": 50, "scan_ms": 20, "poll_ms": 20, "estop_budget_ms": 150 }
  },
  "stats": { "modbus_requests": 3011, "late_steps": 0, "scan_count": null }
}
```

## 2. Fields

| Field | Meaning |
| --- | --- |
| `version` | Always `1`. |
| `plant` | The plant's `id` and version hash ([`plant-format.md`](plant-format.md) §11). |
| `scenario`, `faults` | The scenario run and the fault ids active in it. |
| `step_ms`, `duration_ms` | The simulation step and the recorded length. |
| `t_ms` | Sample times, `t_ms[k] = k × step_ms`. Every signal has one value per entry. |
| `signals[]` | One entry per I/O tag (in I/O map order), then one per component state signal (in component order). |
| `signals[].kind` | `input`, `output` or `state`. |
| `signals[].type` | `BOOL`, `INT` (raw register value, exactly what the PLC read or wrote) or `REAL` (component state in engineering units). |
| `signals[].source` | `operator` (operator inputs), `plant` (plant inputs and states) or `plc` (outputs). |
| `signals[].iec_location`, `unit` | From the I/O map; `null` for states without them. |
| `signals[].faulted` | True when an active fault in this run overrides or freezes the signal at some point. |
| `signals[].actual_signal` | Optional. On a faulted signal, the state signal that carries what it should have read (§7); absent or `null` otherwise. |
| `signals[].values` | Booleans for `BOOL`, integers for `INT`, numbers rounded to 4 decimals for `REAL`. |
| `events[]` | Operator actions (`action`: `signal`, `value`) and fault edges (`fault_on`, `fault_off`: `fault`), in time order. A fault that lasts the whole run has only `fault_on`. |
| `assertions[]` | One result per assertion that applies to this scenario, plant assertions first, then safety rules. Each has `id`, `fixed`, `text`, `expression`, `status` (`passed` or `failed`), `checks`, and `failures[]`, each with `start_ms`, `end_ms` (exclusive) and `message`. |
| `outcome` | `passed` only if every result passed, otherwise `failed`. |
| `provenance` | What the trace was produced from (§4). |
| `stats` | `modbus_requests`: requests the plant served. `late_steps`: steps the engine started more than half a step late. `scan_count`: the runtime's scan count, or `null`, because Runtime v4 does not expose one (B1 spike §3). |

## 3. Sampling order

At every step `k` the engine does the following, in order. Sample `k` therefore holds the outputs the plant
acted on and the inputs it presented during that step.

1. Apply operator actions and fault edges due at `t_ms[k]`.
2. Read the outputs (coils and holding registers) the PLC last wrote.
3. Step the components by `step_ms`.
4. Compute the inputs and apply active fault overrides. Write them to the Modbus image.
5. Record the sample.

The scenario clock starts (`t = 0`) as the runtime is told to start, so the trace covers the
program's start-up (`SR-STARTUP`). The runner checks that the PLC has polled the plant before
the scenario's first action, at or after `timing.startup_s`. If it has not, the run ends with an
error. It never produces a trace that judges a program that was not running.

## 4. Provenance

| Field | Source |
| --- | --- |
| `plant_version` | The plant's version hash. |
| `program_sha256` | SHA-256 of the program source as UTF-8. |
| `compiler` | STruC++ name and version reported by the compile ([`toolchain.md`](toolchain.md)). |
| `runtime` | The runtime version reported by the build and the pinned image. |
| `simulator_version` | `aiplc_simulator.__version__`. |
| `seed` | Seed of the run's random generator (sensor noise). The same seed gives the same noise. |
| `timing` | The plant's timing and the E-stop budget the safety rule used. |

## 5. Equivalent traces (determinism)

The runtime runs in real time and the host does not schedule it in real time, so two runs of the
same program, plant, scenario and seed differ by a step or two in when things happen. Traces are
therefore compared for **equivalence**, not byte equality. Two traces are equivalent when all of
the following hold:

1. They have the same plant version, scenario, faults, step and signal list (names, types and
   `actual_signal`).
2. **Assertion results are identical:** the same ids, statuses and check counts.
3. **Digital signals:** for every `BOOL` signal, the transitions (sample index and new value)
   occur in the same order with the same values, and each pair is at most **2 steps** apart.
4. **Analog signals:** for every `INT` and `REAL` signal and every sample `k` in one trace, some
   sample within **±2 steps** of `k` in the other trace differs by at most **1 %** of the
   signal's range in the reference trace (minimum absolute band 1).
5. Durations differ by at most 2 steps.

For a plant with real process times ([`plant-format.md`](plant-format.md) §13) the tolerance in rules 3 to 5 is
100 steps (5 s): sensor noise on a slow curve moves a change by a few seconds. Rule 2 stays the same, so nothing the
program must do gets more time.

`aiplc_simulator.compare` implements this. The determinism test (a scenario run twice) and the
CI check of committed reference traces (`aiplc-sim check-reference`) both use it. Failing windows
are compared through the results in rule 2, not by position.

## 6. Size and streaming

Traces are at most 12,000 samples, or 24,000 for a plant with real process times
([`plant-format.md`](plant-format.md) §12 and §13) × at most 200
signals. A 40 s reference trace of a small plant is about 50–100 KB of JSON. The columnar shape
(`t_ms` and one `values` array per signal) is what F2's viewer decimates. F4's live stream sends the same
signal values in decimated chunks (`io_sample` in [`run-events.v1`](run-events.md), B4); traces of
runs are stored compressed with the SHA-256 of their canonical JSON ([`runs.v1`](runs.md) §7).

## 7. What a faulted signal should have read

A fault makes the PLC read a value the plant did not produce. To show the difference ("should
have read"), a faulted signal may name, in `actual_signal`, the state signal that carries the
plant's true value. The engine sets it; viewers draw it as given and never work it out from the
plant's bindings, so the two cannot drift.

`actual_signal` is set only where the state signal equals the tag, sample for sample, whenever no
fault is active:

| Fault | Target | `actual_signal` |
| --- | --- | --- |
| `stuck_sensor` | A BOOL input bound to a `level_switch` `output` port | `<switch id>.active` |
| `stuck_sensor` | Any other input (for example a motor or pump `feedback`, which lags `running` by `feedback_delay_s`) | none |
| `sensor_failure` | An INT input from a `level_sensor` | none: the register is raw, the state is in engineering units |
| `jammed_actuator` | A motor, pump or valve | none: its state signals already show the real state, and its feedback follows it |
| `estop` | The E-stop input | none: the operator's input is the fault itself |

The pairs that qualify are listed in one table in the engine (`aiplc_simulator.engine`), and a
test proves each of them on the committed reference traces: in every scenario without faults,
the tag equals its state signal at every sample. A new pair is added to this section, the table
and the test together.

The field is optional and additive: traces recorded without it stay valid `trace.v1` documents.
Two traces are equivalent (§5) only if their signals name the same `actual_signal`.
