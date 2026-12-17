# aiplc-simulator

The plant simulator that verifies PLC programs (phase B2). A plant is served to the PLC runtime
as a Modbus TCP slave ([ADR-0004](../../docs/adr/0004-plants-as-modbus-slaves.md)), stepped at a
fixed 50 ms through scripted operator actions and injected faults, recorded as a `trace.v1`
trace and judged by the plant's assertions and the fixed safety rules.

| Module | Role |
| --- | --- |
| `model`, `loader` | `plant.v1` models; YAML → JSON Schema → Pydantic → semantic checks; version hash |
| `registry` | The plants in `plants/` and their committed reference traces |
| `components` | Motor, pump, valve, tank, level switch, level sensor |
| `engine` | `SimulationEngine`: schedule, faults, components, I/O image, recording |
| `assertions/` | The temporal assertion language: parser and evaluator |
| `safety` | The fixed safety rules (`docs/specs/safety-rules.md`), applied in code to every run |
| `evaluation`, `trace` | Judging a run and building the `trace.v1` document |
| `compare` | Trace equivalence with its timing and analog tolerances |
| `link`, `modbus_slave` | The plant's I/O map as the runtime's Modbus master device; the Modbus TCP slave |
| `runner` | `ScenarioRunner`: compile, package, upload, start, step in real time, stop, judge |
| `reference`, `cli` | The reference suites and the `aiplc-sim` command |
| `testing` | `run_soft`: a Python stand-in PLC for fast unit tests (never used for verification) |
| `motor_plant` | B1's hand-written motor test plant, kept for B1's integration test |

Specs: [`plant-format.md`](../../docs/specs/plant-format.md),
[`trace-format.md`](../../docs/specs/trace-format.md),
[`safety-rules.md`](../../docs/specs/safety-rules.md). Usage: [`plants/README.md`](../../plants/README.md).
