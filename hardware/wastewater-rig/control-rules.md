# Rig control rules

The rules the rig's program must follow, and the check in
[`plants/wastewater-rig/plant.yaml`](../../plants/wastewater-rig/plant.yaml) that proves each one in simulation.
Source: the design draft of 7 December 2026 and the decisions of 23 December 2026
([B7](../../docs/roadmaps/backend-roadmap.md)). Tags and addresses: [`io-map.md`](io-map.md).

## Rules from the design draft

| Rule | Checked by |
| --- | --- |
| The emergency stop switches off every output at once. It covers the actuators; the lamps and the buzzer may stay on | `SR-ESTOP`, `A23` |
| P1 never runs when T1 is empty or T2 is at its high level | `A1`, `A2` |
| P2 never runs when T2 is at its low level | `A3` |
| A trip of the overflow float stops feeding and raises the alarm | `A5`, `A6` |
| A fill or decant step that sees no level change within a set time raises a fault | `A7`, `A8` |
| The sludge valve opens only during the desludge step, for a fixed time | `A9`, `A10`, `A11`, `SR-INTERLOCK-1` to `SR-INTERLOCK-3` |
| Manual mode keeps every interlock active | every check above in the manual scenarios, `A19` |

"Raises the alarm" means `LAMP_FAULT` and `BUZZER`.

The rig has floats, not a level transmitter. "No level change" can therefore only be seen as the expected float
not switching within the step's time limit.

## Rules decided on 23 December 2026

| Rule | Checked by |
| --- | --- |
| P2 never runs while T3 is high | `A4` |
| Auto repeats the cycle; manual runs one cycle per START | `A19`, `A20` |
| Settling ends when the turbidity is below the setpoint or at the time limit, then the decant starts | `A14`, `A16`, `A17` |
| Settling never ends before a minimum time | `A13` |
| If the turbidity is already below the setpoint when settling starts, the sensor is not trusted: the program ignores it for that cycle, settles for the full time limit, turns on `LAMP_FAULT` and continues | `A15`, `A16`, `A18`, fault case `turbidity-fails-low` |

The last rule covers a sensor that fails low, which reads as clear water. It turns on the lamp only: the cycle
continues, so the buzzer stays silent.

## Choices made in the plant, not in the draft

These fill gaps so that the reference plant can run. They are easy to change.

- An alarm ends the cycle. The plant stays off until STOP acknowledges the alarm and START begins a new cycle.
- STOP ends the cycle; START begins again with the feed step.
- P1 and P2 never run together, and the air pump never runs with P2 (`SR-INTERLOCK-4`, `SR-INTERLOCK-5`).
- The run lamp is on while a cycle runs (`A24`).

## Process times

Every time is a named value in one place in the program. Changing one makes a new program version, which must
pass verification with those times before it can be deployed. Times are never changed at deployment.

`wastewater-sbr` uses short times, so a cycle takes about 20 s. `wastewater-rig` is the same rig with a cycle of 10 to
15 minutes. A program must pass on both, with only its named times different
([ADR-0020](../../docs/adr/0020-verify-rig-times-in-real-time.md)).

## Open items

- **Circuit diagram: float wiring.** Choose how each float is mounted and wired so that a broken wire reads as
  the safe state. The draft lists five vertical floats, normally open. For `T1_LOW`, `T2_HIGH`, `T2_OVERFLOW` and
  `T3_HIGH`, TRUE is the value that stops a pump. `T2_LOW` needs care: TRUE stops P2, but it also lets the
  sludge valve open.
- **Mega pins.** Blank in [`profile.yaml`](../../plants/wastewater-rig/profile.yaml) until the circuit diagram
  fixes them.
- **Turbidity scale.** Raw value = NTU, 0 to 1000, until the sensor is chosen. Its range and its behaviour in
  clay-laden water are still to be confirmed.
- **Filter column.** It has no input or output, so the simulation leaves it out. The plant drawing shows it on the
  pipe from P2 to T3 as a passive item, labelled as not simulated ([plant format](../../docs/specs/plant-format.md) §8).
