# Plants

Reference plant definitions, one directory per plant. Format:
[`docs/specs/plant-format.md`](../docs/specs/plant-format.md), schema:
[`schemas/plant.schema.json`](../schemas/plant.schema.json). Served read-only by `plants.v1`
([`docs/specs/plants.md`](../docs/specs/plants.md)).

```text
plants/<id>/
  plant.yaml                    the definition; <id> must equal the directory name
  golden.st                     must pass every assertion and safety rule in every scenario
  known-bad/*.st                each must fail the assertion its plant.yaml entry names
  reference/<scenario>.trace.json   the golden program's committed trace (trace.v1); .json.gz with real process times
  golden.ladder.json            the same machine as a ladder (ladder.v1); known-bad/ may hold ladders too
  profile.yaml                  only with real hardware: the pin of each tag (docs/specs/deploy-protocol.md)
```

| Plant | Exercises | Scenarios | Phase |
| --- | --- | --- | --- |
| `motor-start-stop` | Latching, active-high E-stop, run feedback with a fault lamp, restart lock-out | normal, estop-mid-run, feedback-lost | B2 |
| `tank-fill-drain` | Valve and pump on one tank, level switches, analog transmitter (FC4) and HMI register (FC16), interlock, active-low E-stop, alarms | normal, stuck-high-switch, sensor-failure, estop-mid-fill | B2 |
| `wastewater-sbr` | The hardware rig: a five-step sequence in auto and manual, transfers between tanks, settling with a turbidity sensor, time limits, overflow alarm, normally-closed STOP | manual-cycle, auto-cycle, tanks-at-limits, high-float-stuck, feed-float-stuck, feed-pump-jammed, decant-pump-jammed, turbidity-fails-high, turbidity-fails-low, estop-mid-feed | B7 |
| `wastewater-rig` | The same machine with the real process times of the rig, provisional until measured (`rig_time_of`, about 75 min per run) | The same ten | B9 |
| `bottling-line`, `traffic-junction` | Counters, timed state machines | | Stretch |

## Working with the reference suites

The suites run on the real compiler and OpenPLC Runtime v4, in real time, so start them first:
`make compiler-image` and `make plc-up`.

```sh
uv run aiplc-sim run --plant tank-fill-drain --program plants/tank-fill-drain/golden.st --scenario normal
uv run aiplc-sim check-reference    # goldens pass and match the committed traces (CI runs this)
uv run aiplc-sim check-known-bad    # every known-bad program fails with its named assertion
uv run aiplc-sim regen-reference    # rewrite reference/ after an intended change; review the diff
```

`regen-reference` writes a trace only when the golden program passes. Commit the new traces with
the change that caused them. Traces are compared for equivalence, not byte for byte
([`trace-format.md`](../docs/specs/trace-format.md) §5): a regenerated trace differs in its
timing jitter, which is expected.

The commands leave out plants with real process times unless `--plant` names one: `wastewater-rig` takes about
75 minutes for the golden program. `make rig-times` checks it, and so does the manually started workflow **Rig times**.

Changing `plant.yaml` changes the plant's version hash (formatting and comments do not), so
regenerate the reference traces in the same change.
