# Fixed safety rules

- **Version:** 1 · **Status:** Accepted (2026-12-17) · **Phase:** B2 · **Applies to:** every plant,
  program and scenario the simulator runs; from B5, every program the agent generates
- **Implemented in:** `aiplc_simulator.safety` (code, not data)
- **Related:** [`plant-format.md`](plant-format.md) §7 (assertion semantics), [ADR-0008](../adr/0008-verification-levels-for-general-processes.md)

The safety rules are assertions the product adds to every evaluation by itself. A plant declares
the facts they need: which inputs are E-stops, which outputs are actuators, and which output
pairs are interlocked. The rules themselves live in code. They are not part of the plant format,
and no API, CLI option or agent tool can remove, edit or disable them. Plant assertion ids cannot
use the `SR-` prefix. The API returns the rules applied to a plant with `fixed: true`.

A run passes only when every plant assertion **and** every safety rule passes.

## 1. The rules

| Id | Rule | Evaluated as |
| --- | --- | --- |
| `SR-ESTOP` | Pressing the E-stop switches off every actuator within one scan of the PLC seeing it, and keeps them off while it is pressed. | `after(<pressed>, within: B) <all actuators off>` |
| `SR-INTERLOCK-<n>` | The two outputs of interlock *n* (1-based, in declaration order) are never on together. | `never(<A on> and <B on>)` |
| `SR-STARTUP` | Every actuator is off from start-up until the first operator action. | `always(<all actuators off>)` over `[0, t_first_action)` |

Definitions:

- `<pressed>`: the E-stop input is true (`active: high`) or false (`active: low`). A plant with
  several E-stop inputs gets one rule each, `SR-ESTOP-<TAG>`; with one input the id is `SR-ESTOP`.
- `<X on>`: a BOOL output is true, an INT output is not zero. `<all actuators off>` means no
  output with `class: actuator` is on.
- `t_first_action`: the time of the scenario's first operator action. With no actions, the rule
  covers the whole trace. Injected faults are not operator actions.

## 2. Scope: actuators, not indicators

The E-stop and start-up rules cover outputs with `class: actuator` (the default): motors, pumps,
valves, heaters, anything that moves material or energy. Outputs with `class: indicator` (lamps,
horns, HMI flags) are exempt, so a program may light "E-stop active" or a fault lamp while
the E-stop is pressed. Interlocks apply to whichever outputs a plant names, of either class.
*(Decided 17 Dec 2026: the literal "all outputs" would forbid every E-stop or fault lamp.)*

## 3. The E-stop budget B

The simulator observes the PLC only through Modbus, as the rig's I/O board does (ADR-0004).
Between the plant pressing the E-stop and the plant seeing the outputs drop, four delays add up:
the PLC's next poll of the input, the next scan, the next write of the outputs, and the plant's
next simulation step. "Within one scan of the PLC seeing it" is therefore checked against this
budget, computed for each plant from its `timing`:

```text
B = ceil((scan_ms + 2 × poll_ms) / step_ms) × step_ms + step_ms
```

The first term is one scan plus the input and output polls, rounded up to the steps at which the
trace is sampled. The added `step_ms` is one step of margin for host scheduling: the runtime gets
no real-time scheduling in containers under cgroup v1 (B1 spike §6). With the defaults
(20 / 20 / 50 ms) **B = 150 ms**. A program that ignores the E-stop for even one more scan
than it should still fails. A program with a slower task interval gets a larger B only if
the plant declares it in `timing.scan_ms`, which the plant author controls, not the program.

*(Decided 17 Dec 2026. This replaces the literal "within one scan" in roadmap index §5, which a
plant-side trace cannot resolve: B1 measured 0.06–0.12 s from E-stop to output drop. Recorded as
a deviation in B2's Implementation notes.)*

## 4. Why these rules

They are the minimum any controller must satisfy whatever the process: a working emergency stop,
mutually exclusive outputs that stay exclusive, and no machine that starts by itself at power-up.
They hold equally for a reference plant, a composed plant (B10) or the rig (B9). Rules that
depend on the process (overflow, dry running, sequences) are plant assertions, written by the
plant's author and confirmed by the user.

## 5. Results

Safety-rule results appear in a trace's `assertions` alongside plant assertions, with `fixed: true`,
the rule's text, and the expression as evaluated (with B written out, for example
`after(ESTOP, within: 150ms) not INLET and not DRAIN_PUMP`). They are never filtered out of a result.
