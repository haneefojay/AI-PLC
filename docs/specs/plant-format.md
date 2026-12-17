# Plant definition format (`plant.v1`)

- **Version:** 1 · **Status:** Accepted (2026-12-17) · **Phase:** B2 · **Consumed by:** simulator,
  API (`plants.v1`), web (F2), agent (B5), benchmark (B7)
- **Source of truth for shapes:** [`schemas/plant.schema.json`](../../schemas/plant.schema.json)
  (JSON Schema draft 2020-12). This document explains the meaning; the schema decides validity.
- **Related:** [ADR-0004](../adr/0004-plants-as-modbus-slaves.md) (plants as Modbus slaves),
  [`trace-format.md`](trace-format.md), [`safety-rules.md`](safety-rules.md).

A plant definition describes one process the PLC controls: its I/O map, the components that
model it, the operator scenarios it is tested with, the faults that can be injected, and the
assertions a program must satisfy. A definition is a YAML file (`plants/<id>/plant.yaml`) and is
validated against the schema and then against the semantic rules in §10 before anything runs.

## 1. Top level

```yaml
version: 1
id: tank-fill-drain
name: Tank fill and drain
description: A tank filled through an inlet valve and emptied by a drain pump.
timing: { step_ms: 50, scan_ms: 20, poll_ms: 20, startup_s: 2 }
io: [...]           # §2
components: [...]   # §3
interlocks: [...]   # §4
faults: [...]       # §5
scenarios: [...]    # §6
assertions: [...]   # §7
diagram: {...}      # §8
reference: {...}    # §9, reference plants only
```

| Field | Rules |
| --- | --- |
| `version` | Always `1`. A breaking change bumps it and needs an ADR. |
| `id` | Lower-case kebab-case, 3–48 characters; equals the plant's directory name. |
| `name`, `description` | Plain text shown to users (≤ 80 and ≤ 600 characters). |
| `timing.step_ms` | Simulation step, 10–1000 ms, default 50. The engine steps and records one sample per step. |
| `timing.scan_ms` | The PLC task interval the plant's programs are expected to declare, 1–1000 ms, default 20. Used for the E-stop budget ([`safety-rules.md`](safety-rules.md)). |
| `timing.poll_ms` | The Modbus poll cycle (`cycle_time_ms`) for every I/O block, 10–1000 ms, default 20. |
| `timing.startup_s` | Start-up window, 0.5–30 s, default 2. No operator action or E-stop fault may happen earlier (§6), so the PLC is running and polling before the scenario begins. |

Every object in the schema has `additionalProperties: false`. In particular, there is no field
that removes, edits or disables a safety rule.

## 2. I/O map (`io`)

The I/O map is the program's located variables. The Modbus table follows from `type` and
`direction`, and the IEC location follows from the table and `address`, exactly as ADR-0004
fixes it:

| `type` | `direction` | Modbus table | Function code | IEC location for `address` = n |
| --- | --- | --- | --- | --- |
| `BOOL` | `input` | Discrete input | FC 2 (read) | `%IX(n div 8).(n mod 8)` |
| `BOOL` | `output` | Coil | FC 15 (write) | `%QX(n div 8).(n mod 8)` |
| `INT` | `input` | Input register | FC 4 (read) | `%IW n` |
| `INT` | `output` | Holding register | FC 16 (write) | `%QW n` |

```yaml
- tag: ESTOP
  type: BOOL
  direction: input
  address: 2
  description: Emergency stop, true while pressed
  role: estop
  active: high
- tag: LEVEL
  type: INT
  direction: input
  address: 0
  description: Tank level transmitter
  unit: "%"
  scale: { raw_min: 0, raw_max: 10000, eng_min: 0, eng_max: 100 }
- tag: INLET
  type: BOOL
  direction: output
  address: 0
  description: Inlet valve solenoid
  class: actuator
```

| Field | Rules |
| --- | --- |
| `tag` | IEC identifier in upper case: `^[A-Z][A-Z0-9_]{0,31}$`. Unique in the plant. |
| `type` | `BOOL` or `INT`. `INT` registers carry 0–32767. |
| `direction` | `input` (plant → PLC) or `output` (PLC → plant). |
| `address` | Offset in its table: 0–63 for bits, 0–31 for registers. Unique per table. |
| `description` | Plain text, ≤ 200 characters. |
| `role` | Inputs only. `estop` marks an emergency-stop input. Every plant has at least one. |
| `active` | With `role: estop` only: `high` (true while pressed, the default) or `low` (false while pressed, normally-closed wiring). |
| `class` | Outputs only: `actuator` (default) or `indicator`. Safety rules apply to actuators ([`safety-rules.md`](safety-rules.md) §2). |
| `unit`, `scale` | `INT` only. `scale` maps raw register values to engineering units for display. Assertions and traces use raw values for I/O tags; engineering values come from component state (§3). |

An **operator input** is an input that no component drives (§3): pushbuttons, selectors and
E-stops. Scenarios may only act on operator inputs. A **plant input** is driven by exactly one
component port: sensors and feedback contacts.

## 3. Components (`components`)

Components are the tested building blocks of the plant model (component library v1). Each one
has an `id` (`^[A-Z][A-Z0-9_]{0,15}$`, unique, distinct from every tag), a `type`, an optional
`name`, `params` and `bind` (ports bound to I/O tags). Every simulation step runs in three
phases: drives (`motor`, `pump`, `valve`), then tanks, then sensors (`level_switch`,
`level_sensor`), each phase in the order listed. A tank therefore sees the flows of the same
step, and a sensor sees that step's level. Each component exposes **state signals**, recorded in the trace as `<id>.<state>` and
usable in assertions.

| `type` | `bind` (port → tag) | `params` (defaults) | State signals |
| --- | --- | --- | --- |
| `motor` | `command`: BOOL output (required); `feedback`: BOOL input (optional) | `feedback_delay_s` (0.2) | `running` |
| `pump` | `command`: BOOL output; `feedback`: BOOL input (optional) | `flow_lps` (required), `tank` (required, the tank it draws from), `feedback_delay_s` (0.2) | `running`, `flow_lps` |
| `valve` | `command`: BOOL output | `flow_lps` (required), `tank` (required, the tank it feeds), `travel_s` (0) | `position` (0–1), `flow_lps` |
| `tank` | none | `capacity_l` (required), `initial_l` (0) | `level_l`, `level_pct`, `overflow` |
| `level_switch` | `output`: BOOL input | `tank` (required), `at_pct` (required), `true_when`: `above` or `below` (required) | `active` |
| `level_sensor` | `output`: INT input with `scale` | `tank` (required), `noise_pct` (0) | `reading_pct` |

Behaviour, per step of `dt` seconds:

- **motor:** `running` follows `command` (unless jammed, §5). `feedback` turns true once the motor
  has been running for `feedback_delay_s`, and false as soon as it stops.
- **pump:** like a motor. While running and the tank holds liquid, it draws
  `flow_lps × dt` litres, never more than the tank holds.
- **valve:** `position` moves towards 1 (command on) or 0 (command off) at `1 / travel_s` per
  second (instantly when `travel_s` is 0), and adds `flow_lps × position × dt` litres to its tank.
- **tank:** `level_l` is the sum of inflows minus outflows, clamped to `[0, capacity_l]`.
  `overflow` is true while the tank is full and inflow exceeds outflow. When pumps ask for more
  than the tank holds, each gets a proportional share.
- **level_switch:** `active` is `level_pct ≥ at_pct` (`above`) or `level_pct ≤ at_pct` (`below`).
- **level_sensor:** `reading_pct` is the tank's `level_pct`, plus uniform noise of
  `±noise_pct` from the run's seeded generator, clamped to 0–100. The register carries
  `reading_pct` scaled linearly from `[eng_min, eng_max]` to `[raw_min, raw_max]`, rounded.

## 4. Interlocks (`interlocks`)

```yaml
interlocks:
  - outputs: [INLET, DRAIN_PUMP]
    reason: Filling and draining at once wastes water and hides a level fault.
```

Each entry names two different outputs that must never be on together. The fixed safety rule
`SR-INTERLOCK-<n>` checks every pair ([`safety-rules.md`](safety-rules.md)). Plants may declare
none.

## 5. Faults (`faults`)

```yaml
faults:
  - id: stuck-high-switch
    type: stuck_sensor
    description: The high level switch is stuck at FALSE.
    target: LS_HIGH
    value: false
  - id: estop-mid-fill
    type: estop
    description: The operator presses the E-stop while the tank fills.
    at_s: 12
    duration_s: 4
```

| `type` | Fields | Effect from `at_s` (default 0) |
| --- | --- | --- |
| `stuck_sensor` | `target`: plant input tag; `value`: BOOL or integer | The PLC reads `value` whatever the plant does. |
| `sensor_failure` | `target`: plant INT input tag; `reads`: `low` or `high` | Wire break (`low`, reads `raw_min`) or short (`high`, reads `raw_max`). |
| `jammed_actuator` | `target`: a `motor`, `pump` or `valve` component | The component keeps the state it had when the fault started and ignores its command; feedback follows the real state. |
| `estop` | `duration_s` (0.5–60); `at_s` ≥ `timing.startup_s` | The plant's (first) E-stop input reads pressed for `duration_s`, then released. |

`id` is kebab-case and unique. A fault is active only in the scenarios that list it (§6).
Traces mark the signals a fault touches, and F2 labels them "FAULT INJECTED".

## 6. Scenarios (`scenarios`)

```yaml
scenarios:
  - id: normal
    description: Start, fill to high, drain to low, stop.
    duration_s: 40
    faults: []
    actions:
      - { at_s: 2, press: START_PB }
      - { at_s: 30, press: STOP_PB, hold_s: 1 }
      - { at_s: 35, set: MODE, value: true }
```

| Field | Rules |
| --- | --- |
| `id` | Kebab-case, unique. |
| `description` | Plain text. |
| `duration_s` | 5–120 s. |
| `faults` | Fault ids active in this scenario (default none). A scenario with faults is a **fault case**. |
| `actions` | Operator actions in time order. `press` sets a BOOL operator input true for `hold_s` (default 0.5 s) and then false. `set` holds a value (BOOL or integer) until changed. Every `at_s` is ≥ `timing.startup_s` and < `duration_s`. |

Times are rounded to the nearest simulation step. Actions apply at the start of their step.

## 7. Assertions (`assertions`)

```yaml
assertions:
  - id: A1
    text: The tank never overflows.
    expression: never(T1.overflow)
  - id: A2
    text: The motor runs within 0.5 s of START.
    expression: "eventually(MOTOR, within: 500ms) after START_PB"
    scenarios: [normal]
```

In YAML, quote an expression that contains `: ` (as `within:` does), or YAML reads it as a mapping.

`id` matches `^A[0-9]{1,3}$` and is unique. (`SR-` ids are reserved for the fixed safety rules.)
`text` is the plain-language rule shown to users. `scenarios` limits the assertion to those
scenarios; by default it applies to all. Expressions are parsed when the plant loads, so a
malformed expression or unknown signal rejects the plant before anything runs.

### 7.1 Grammar

```text
assertion  := "always" "(" expr ")"
            | "never" "(" expr ")"
            | "eventually" "(" expr "," "within" ":" duration ")" [ "after" expr ]
            | "after" "(" expr "," "within" ":" duration ")" expr [ "until" expr ]
expr       := term { "or" term }
term       := factor { "and" factor }
factor     := "not" factor | comparison
comparison := operand [ ("=" | "<>" | "<" | "<=" | ">" | ">=") operand ]
operand    := signal | number | "TRUE" | "FALSE" | "(" expr ")"
signal     := TAG | COMPONENT "." STATE
duration   := number ( "ms" | "s" | "m" )
```

Keywords are case-insensitive. A bare signal is true when the signal is true (BOOL) or non-zero
(numbers). In `after expr` and the final `expr` of `after(...)`, the expression runs to the end
of the assertion, or to `until`.

### 7.2 Semantics

Assertions are evaluated on the **recorded trace**, never on live values, so a result can be
reproduced from the trace alone. Samples are `s_0 … s_(n−1)` at `t_k = k × step_ms`. A
**rising edge** of `Q` is a sample where `Q` is true and the previous sample is false; a `Q`
that is true at `s_0` counts as a rising edge at `t_0`. Each result reports `checks` (how many
times the rule was checked) and, when it fails, the **failing windows** `[start_ms, end_ms)`.

| Form | Passes when | Checks | Failing window |
| --- | --- | --- | --- |
| `always(P)` | `P` holds at every sample | 1 | Each maximal run of samples where `P` is false |
| `never(P)` | `always(not P)` | 1 | Each run where `P` is true |
| `eventually(P, within: D) after Q` | For every rising edge of `Q` at `t`, `P` holds at some sample in `[t, t + D]` | One per edge | `[t, t + D]` (clipped to the trace) |
| `eventually(P, within: D)` | Same, with one check at `t_0` | 1 | `[0, D]` |
| `after(Q, within: D) P` | For every rising edge of `Q` at `t`, `P` holds at every sample from `t + D` until `Q` next becomes false (or the trace ends) | One per edge | Each run of violating samples |
| `after(Q, within: D) P until R` | Same, but the check also ends at the first sample after `t` where `R` holds | One per edge | Each run of violating samples |

`until` expresses "after this, stay so until the operator acts". For example,
`after(not ESTOP, within: 150ms) not MOTOR until START_PB` says the motor stays off after the
E-stop is released until START is pressed again.

If the trace ends before an `eventually` deadline and `P` has not held, the check **fails**
("trace ended before the deadline"): a check that cannot be decided is never a pass. If `Q`
falls before `t + D`, that `after` check passes with nothing to check. Scenarios hold
triggers such as the E-stop longer than the deadline.

## 8. Diagram (`diagram`)

Layout hints for F2's `<PlantView>`, so plants are drawn the way their authors laid them out.

```yaml
diagram:
  width: 480
  height: 280
  items:
    - { ref: T1, symbol: tank, x: 200, y: 60 }
    - { ref: START_PB, symbol: pushbutton, x: 20, y: 220, label: Start }
  links:
    - { from: V1, to: T1, kind: pipe }
```

| Field | Rules |
| --- | --- |
| `width`, `height` | Canvas size in abstract units, 100–2000. |
| `items[].ref` | A component id or an I/O tag; each at most once. |
| `items[].symbol` | `tank`, `pump`, `valve`, `motor`, `level_switch`, `level_sensor`, `pushbutton`, `selector`, `estop`, `lamp`. |
| `items[].x`, `y` | Top-left position inside the canvas. |
| `items[].label` | Optional short label (≤ 24 characters); defaults to the ref. |
| `links[]` | `from` and `to` refer to items; `kind` is `pipe` (process flow) or `signal`. |

## 9. Reference programs (`reference`)

Only reference plants have this section. It names the golden program and the known-bad programs,
relative to the plant's directory:

```yaml
reference:
  golden: golden.st
  known_bad:
    - file: known-bad/no-latch.st
      description: Motor runs only while START is held.
      scenario: normal
      fails: A2
```

The golden program must pass every assertion and safety rule in every scenario. Each known-bad
program must fail in its `scenario` with the assertion (or `SR-` rule) named in `fails`. It may
fail others as well. Programs declare `CONFIGURATION Config0` with a task interval equal to
`timing.scan_ms` ([`toolchain.md`](toolchain.md) §6).

## 10. Semantic rules (checked on load)

Beyond the schema, a plant is rejected when any of these fail. The loader names the field.

1. Tags are unique. Component ids are unique and distinct from tags. Addresses are unique within each table.
2. At least one input has `role: estop`. `role` and `active` appear only on BOOL inputs, `class` only on outputs, and `scale`/`unit` only on INT tags.
3. Each `bind` port names a tag of the right type and direction. Each plant input is driven by
   exactly one port, and each output is commanded by at most one port.
4. `tank` params refer to a `tank` component. A `level_sensor`'s output has a `scale`.
5. Interlocks name two different outputs.
6. Fault targets exist and have the kind the fault type needs. A `stuck_sensor` value matches the target's type.
7. Scenario fault ids exist. Action targets are operator inputs, and `set` values match their
   type. Times are in order and inside the window `[startup_s, duration_s)`. The estop fault's
   `at_s + duration_s` ≤ the scenario's `duration_s`.
8. Assertion ids are unique. Expressions parse, and every signal they name exists. Scenario
   ids they list exist.
9. Diagram refs exist. Links join items.
10. Reference files exist inside the plant directory. Each known-bad entry's `scenario`
    exists, and its `fails` names an assertion or a safety-rule id that applies to that scenario.

## 11. Version hash

A plant's **version** is `sha256:` followed by the SHA-256 of its definition as canonical JSON
(the YAML parsed, keys sorted, no insignificant whitespace). Reformatting the YAML keeps the
version; any change in content changes it. Traces, API responses and (from B4) run reports carry
it as provenance.

## 12. Bounds

Definitions are trusted files in the repository in B2. Untrusted, composed definitions arrive in
B10. The bounds still hold for every definition: at most 64 bits and 32 registers per
direction, 32 components, 16 interlocks, 32 faults, 16 scenarios, 64 actions per scenario,
64 assertions with expressions of ≤ 400 characters, and 120 s per scenario. A scenario
therefore never records more than 12,000 samples (120 s at 10 ms).
