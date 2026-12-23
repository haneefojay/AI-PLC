# Schema examples

Every schema has examples that run in CI (`packages/simulator/tests/test_schemas.py`).
Files named `valid-*` must validate. Files named `invalid-*` must fail, each for exactly
the reason listed here (and in a YAML file's first comment line).

| File | Fails because |
| --- | --- |
| `plant/invalid-safety-switch.yaml` | No field can disable the safety rules (`additionalProperties: false`) |
| `plant/invalid-tag.yaml` | Tags are upper-case IEC identifiers |
| `plant/invalid-role-on-output.yaml` | `role: estop` belongs to a BOOL input |
| `plant/invalid-scenario-too-long.yaml` | Scenarios last at most 120 s |
| `plant/invalid-assertion-id.yaml` | `SR-` ids are reserved for the fixed safety rules |
| `trace/invalid-int-values.json` | `INT` signals carry integers, not booleans |
| `trace/invalid-no-provenance.json` | Every trace carries its provenance |
| `trace/invalid-outcome.json` | The outcome is `passed` or `failed`, nothing else |
| `trace/invalid-actual-signal-not-state.json` | `actual_signal` names a component state signal (`<id>.<state>`), never a tag |
| `io-spec/invalid-override.json` | Safety switches are forbidden |
| `run-event/invalid-round.json` | Rounds start at one |
| `ladder/invalid-empty-branch.json` | An empty series would be a wire that bypasses its neighbours |
| `ladder/invalid-lowercase-tag.json` | Tags are upper-case IEC identifiers |
| `ladder/invalid-two-blocks.json` | A rung has at most one timer or counter |
| `ladder/invalid-safety-switch.json` | No field can disable the safety rules (`additionalProperties: false`) |
| `benchmark-task/invalid-check-without-source.yaml` | Every check names the requirement it follows from |
| `benchmark-task/invalid-no-held-out.yaml` | Every task has one held-out scenario |
| `benchmark-task/invalid-safety-switch.yaml` | No field can disable the safety rules (`additionalProperties: false`) |
| `ladder/invalid-raw-st.json` | A logic rung carries no ST; only an `st` rung does |

`io-spec/valid-batch-mixer.json` and `ladder/valid-batch-mixer.json` belong together: a sequence of four
steps (fill, heat, mix, drain) and a ladder that passes its test bench. `ladder/valid-every-element.json`
uses every element once. `ladder-vectors/power-flow.json` is not a schema example: it lists inputs and
the values, power and timer states that every implementation of `ladder.v1` must compute from them.
