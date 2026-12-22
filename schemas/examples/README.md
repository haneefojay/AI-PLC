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
