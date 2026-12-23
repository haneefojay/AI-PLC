# `ladder.v1`: ladder model, validation and compilation

- **Version:** 1 · **Status:** Accepted (2026-12-22; named times added in B9, 2026-12-23) · **Phase:** B6 · **Consumed by:** agent, web
  (F6), export (B8), deployment (B9)
- **Related:** [ADR-0005](../adr/0005-ladder-model-as-generation-target.md) · [`io-spec.v1`](io-spec.md) ·
  [`runs.v1`](runs.md) · [`agent.v1`](agent-tools.md) · [`toolchain.v1`](toolchain.md) ·
  [`safety-rules.md`](safety-rules.md)
- **Source of truth for shapes:** [`schemas/ladder.schema.json`](../../schemas/ladder.schema.json) for the
  model, `apps/api/openapi.json` (tags `ladder`, `programs`) for the endpoints.

A **ladder model** is a JSON description of a ladder program. The agent writes it, an engineer can
edit it, and our own compiler turns it into Structured Text (ST). ST stays the artifact that is
compiled, verified, exported and deployed. Because the ST is always derived from the model, the
ladder and the ST cannot disagree.

## 1. The model

| Field | Meaning |
| --- | --- |
| `version` | `1` |
| `name` | The program name in the ST: lowercase letters, digits and `_`, at most 32 characters |
| `io` | The I/O map: `tag`, `type` (`BOOL`, `INT`), `direction`, `address`, `class` (outputs only: `actuator`, the default, or `indicator`), optional `description` |
| `variables` | Internal values: `name`, `type`, optional `initial`, optional `description` |
| `times` | Optional, at most 64 **named times**: `name`, `value_ms` (1 to 86,400,000), optional `description` (added in B9) |
| `rungs` | 1 to 200 rungs, evaluated from top to bottom |

Addresses map to IEC locations as in [`plants.v1`](plants.md): BOOL input 10 is `%IX1.2`, BOOL output
0 is `%QX0.0`, INT input 0 is `%IW0`, INT output 0 is `%QW0`.

**Names.** Tags, variables, named times, timers and counters share one namespace. They follow the tag rule of
`io-spec.v1` (`^[A-Z][A-Z0-9_]{0,31}$`), are unique, and are not reserved words. Reserved words are the
IEC keywords, types, and standard functions and blocks, and the names that break the native build of
the pinned compiler (C macros such as `NAN` or `EIO`).

### Named times (added in B9)

A process time is a value of the process, not of one rung: how long the tank settles, or how long a pump may run
before the alarm. Named times keep all of them in one place, so an engineer can read and change them together.

- A timer's `preset_ms` is a number, or the name of a time: `{"type":"ton","name":"T1","preset_ms":"SETTLE_MIN"}`.
- A comparison with a timer's `ET` takes a number of milliseconds or the name of a time.
- Nothing else can use a named time, and nothing can write one.
- A model without `times` is as valid as before, and compiles to the same bytes.

Changing a time makes a new program version, which must be verified again. Two programs have the **same logic** when
their compiled ST differs only in the values of its named times (§4).

### Rungs

Every rung has an `id` (lowercase, unique, at most 32 characters), a `comment` (1 to 200 characters,
what the rung is for) and a `kind`.

**`kind: "logic"`** is read from left to right: conditions, then at most one block, then outputs.

| Field | Meaning |
| --- | --- |
| `logic` | The conditions: one element of the tree below. May be null only when every output is a `move` |
| `block` | Null, or one timer or counter |
| `outputs` | 0 to 16 outputs. A rung needs a block or at least one output |

| Logic element | Shape | Passes power when |
| --- | --- | --- |
| Normally open contact | `{"type":"no","tag":"START_PB"}` | the value is TRUE |
| Normally closed contact | `{"type":"nc","tag":"STOP_PB"}` | the value is FALSE |
| Comparison | `{"type":"compare","op":">=","left":"LEVEL","right":9200}` | the comparison holds. `op` is one of `=`, `<>`, `<`, `<=`, `>`, `>=` |
| Series | `{"type":"series","items":[…]}` | every item passes (AND) |
| Parallel | `{"type":"parallel","items":[…]}` | at least one item passes (OR) |

A contact names a BOOL tag or variable, or a block's output (`T1.Q`). A comparison's `left` is an INT
tag or variable, a counter value (`C1.CV`) or a timer's elapsed time (`T1.ET`). `right` is an INT
name or a number. With `T1.ET`, `right` is a number of **milliseconds** or a
named time.

| Block | Shape | `Q` |
| --- | --- | --- |
| On-delay timer | `{"type":"ton","name":"T1","preset_ms":2000}` | TRUE once the conditions have held for the preset |
| Off-delay timer | `{"type":"tof", …}` | TRUE while the conditions hold and for the preset after |
| Pulse timer | `{"type":"tp", …}` | TRUE for the preset after the conditions become TRUE |
| Up counter | `{"type":"ctu","name":"C1","preset":5,"reset":<logic>}` | TRUE when the count reaches the preset |
| Down counter | `{"type":"ctd","name":"C1","preset":5,"load":<logic>}` | TRUE when the count is 0. A counter that was never loaded is at 0, so `Q` is TRUE at power-up |

A block name is used by one block only. Power continues to the outputs through the block's `Q`.
Other rungs read `T1.Q`, `T1.ET`, `C1.Q` and `C1.CV`.

| Output | Shape | Effect on every scan |
| --- | --- | --- |
| Coil | `{"type":"coil","tag":"MOTOR"}` | the tag takes the state of the power, TRUE or FALSE |
| Set coil | `{"type":"set","tag":"STEP_FILL"}` | with power, the tag becomes TRUE and stays |
| Reset coil | `{"type":"reset","tag":"STEP_FILL"}` | with power, the tag becomes FALSE and stays |
| Move | `{"type":"move","value":5000,"tag":"VALVE_POS"}` | with power, the INT tag takes the value (a number or an INT name) |

`move` exists because an ST block may not write an actuator: an INT actuator is driven by a rung, so the
decision stays visible.

**`kind: "st"`** is an ST block for analog scaling and maths. `st` holds one to 16 assignments
(at most 2000 characters), for example `HMI_LEVEL := LEVEL / 100;`. The rules in §3 apply.

### Sequences

A sequence is written with **step bits**: one BOOL variable per step, a rung per transition that
resets the finished step and sets the next one, and rungs that drive the outputs from the step bits.
[`valid-batch-mixer.json`](../../schemas/examples/ladder/valid-batch-mixer.json) shows a complete one.

## 2. Evaluation rules

These rules define the meaning of a model. The compiler, the renderer's power flow and the test
interpreter all follow them; [`power-flow.json`](../../schemas/examples/ladder-vectors/power-flow.json) holds
shared test vectors.

1. Inputs are read once at the start of a scan and outputs are written once at its end. The task
   runs every 20 ms.
2. Rungs run from top to bottom. A rung sees the values written by the rungs above it in the same
   scan, and the previous scan's values for everything written by itself or below.
3. A rung's conditions are evaluated once, before its block and outputs. An output of the rung never
   changes the power of that same scan.
4. The outputs of a rung are applied from first to last.
5. BOOL values start FALSE and INT values start at 0 unless `initial` says otherwise.
6. A timer starts on the scan where its conditions change, and `ET` is measured from that scan. `ET` stops at
   the preset. A pulse timer ignores its conditions while the pulse runs.
7. A counter counts when its conditions change from FALSE to TRUE (also on the first scan). `reset` and
   `load` win over a count. An up counter stops at its preset and a down counter stops at 0.

## 3. Validation

Validation happens in two stages. **Shape** (types, ranges, unknown fields, limits) is checked first
and answers `422`. **Meaning** is checked next, and every problem is reported with a stable `code`, a
`message`, the `rung` id (or null) and the `path` to the element, for example
`rungs[2].logic.items[0].tag`. At most 50 problems are returned.

| Code | Problem |
| --- | --- |
| `reserved_name` | A name is a reserved word |
| `duplicate_name` | Two tags, variables or blocks share a name, or the program name repeats one |
| `duplicate_rung` | Two rungs share an id |
| `duplicate_address` | Two I/O points of the same type and direction share an address |
| `bad_address` | The address is outside the I/O image (BOOL 0–63, INT 0–31) |
| `bad_class` | `class` on an input |
| `bad_initial` | The initial value does not match the variable's type |
| `unknown_name` | A rung uses a name that is not declared, or a member the block does not have |
| `wrong_type` | A BOOL is needed and the name is an INT, or the reverse, or a named time is used where a value is needed |
| `bad_value` | A number does not fit the value it is compared with or moved to, or a timer's `ET` is compared with something other than a time |
| `input_written` | An output element or ST block writes an input |
| `double_coil` | Two normal coils drive the same tag |
| `mixed_coils` | A tag is driven by a normal coil and also by set or reset, or set and reset by the same rung |
| `empty_rung` | A rung has no block and no output |
| `missing_logic` | A rung with a block or a coil has no conditions |
| `too_deep` | Series and parallel branches are nested more than 8 levels |
| `too_large` | More than 2000 logic elements, or the compiled ST is larger than 64 KiB |
| `io_mismatch` | The I/O map differs from the one it is checked against |
| `st_syntax` | An ST block is not a list of plain assignments |
| `st_not_allowed` | An ST block uses something other than integer arithmetic: `IF`, `CASE`, a loop, a call other than `ABS`, `MIN`, `MAX` or `LIMIT`, a comment or a pragma |
| `st_actuator` | An ST block writes an actuator output |
| `st_not_int` | An ST block writes or reads a value that is not an INT |
| `st_two_writers` | A value written by an ST block is also written elsewhere |
| `st_feedback` | A value written by ST blocks depends on itself, directly or through other ST blocks |
| `st_divisor` | A divisor is not a number other than 0 |
| `st_overflow` | A result can leave the INT range, or an intermediate the 32-bit range |

An empty series or parallel branch is a shape error: it would be a wire that bypasses its neighbours.

**ST blocks** ([ADR-0005](../adr/0005-ladder-model-as-generation-target.md)). An ST block runs on every
scan and holds only assignments to INT values that are not actuators. It cannot make a decision, hold
a state or drive equipment, so it cannot hide a sequence or an interlock. The rule is the same for
the agent and for a person. A program that needs more is saved as an ST program.

- Expressions: whole numbers, INT names, `C1.CV`, `+`, `-`, `*`, `/`, `MOD`, parentheses, `ABS(x)`,
  `MIN(a, b)`, `MAX(a, b)` and `LIMIT(low, x, high)` with numbers for `low` and `high`.
- Division truncates toward zero.
- **No silent overflow.** The pinned compiler wraps a result that does not fit an INT: 32000 + 1000
  becomes −32536. The validator computes the range of every expression from the INT range of its inputs
  and refuses an assignment that could wrap. `LEVEL * 100 / 27648` passes. `LEVEL + OFFSET_RAW` needs
  `LIMIT(-32768, LEVEL + OFFSET_RAW, 32767)`.

**Limits, checked before the model is parsed:** 256 KiB as JSON and 40 nesting levels.

## 4. Compilation

The compiler is a pure function of the model: the same model always gives the same bytes. It never
compiles a model that has problems.

- One ST statement group per rung, in order, under the comment `(* <rung id>: <comment> *)`.
- Comments and descriptions (1 to 200 characters, no NUL) are escaped: white space and control characters become one space, and a
  comment delimiter inside the text is split (`(*` becomes `( *`). They cannot end the comment.
- ST blocks are written from the parsed expression, not copied, so what was checked is what is emitted.
- The program is bound to a 20 ms task in `CONFIGURATION Config0`, as the runtime needs.
- When a rung has a coil and other outputs, its power is stored in `_POWER` first (rule 3).

```text
  (* seal_in: Latch on START. STOP, the E-stop or a fault drop the motor. *)
  MOTOR := (START_PB OR MOTOR) AND NOT STOP_PB AND NOT ESTOP AND NOT FAULT;
```

**Named times** become constants before the other declarations, and the rungs use their names:

```text
  VAR CONSTANT
    SETTLE_MIN : TIME := T#2000ms;  (* settling never ends earlier *)
  END_VAR
```

**Same logic.** `same_logic(a, b)` compares two ST programs token by token. Comments and white space are left out, and
the value of every `TIME` constant declared in a `VAR CONSTANT` block counts as equal. Any other difference counts,
also a time written directly in a statement, an INT setpoint or another name. A program that the reader cannot split
into tokens has the same logic only as a program with the same text. [`runs.v1`](runs.md) §12 uses it.

**Source map.** The compiler returns `source_map`: for every rung its `rung` id and the first and last
line (`start_line`, `end_line`, from 1, inclusive, with the comment). The renderer uses it to
highlight the ST of a rung, and the agent to name the rung of a compiler error.

## 5. Endpoints

Every endpoint needs a session. Errors use the envelope of the
[API conventions](api-conventions.md).

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| `POST /v1/ladder/validate` | `ladder`, optional `io` (the confirmed I/O map to check against) | `200 {"valid", "problems"}` | 401, 413, 422 (shape), 429 |
| `POST /v1/ladder/compile` | `ladder` | `200 {"source", "sha256", "size_bytes", "source_map"}` | 401, 413, 422 (shape, or `details` holds the problems), 429 |
| `GET /v1/programs/{program_id}/ladder` | none | `200 {"program_id", "source_kind", "ladder", "source", "source_map"}` | 401, 404 |
| `POST /v1/projects/{project_id}/programs` | `source_kind: "ladder"`, `ladder`, optional `label` | `201 ProgramVersion` ([`runs.v1`](runs.md) §1) | as in `runs.v1`, 422 with the problems |

- Each problem in `details` has the usual `location`, `message` and `type` (the problem's `code`), and also
  its `rung` and `path`.
- A ladder over 256 KiB or nested more than 40 levels answers `413`.
- `validate` and `compile` store nothing. They share a limit of 120 requests a minute per user.
- `compile` is a preview. It does not run the STruC++ compiler (`toolchain.v1` does).
- `io` takes points of `io-spec.v1` or `plants.v1` as they are; other fields are ignored.
- `io` is sent by the client because the ladder module knows nothing about projects or specifications.
  The agent's programs always carry the I/O map of the confirmed specification: the server adds it.
- For an ST program, `ladder` and `source_map` are null and `source` holds the whole text. The view
  shows it as one ST block.

## 6. Not in version 1

Edge contacts, several blocks on one rung, a sequence element (the first fallback in ADR-0005),
filters in ST blocks (a filter needs its own previous value), REAL values, and contacts on the inside of
an output branch.
