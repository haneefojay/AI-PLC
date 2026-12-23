# Rig I/O map

Generated from [`plants/wastewater-sbr/plant.yaml`](../../plants/wastewater-sbr/plant.yaml).
Do not edit it. After a change to the plant, run
`uv run python packages/simulator/tests/regen_rig_docs.py`.

Mega pin numbers are blank in [`profile.yaml`](../../plants/wastewater-sbr/profile.yaml) until
the circuit diagram fixes them.

## Inputs (10)

| Tag | Address | Type | Kind | Meaning |
| --- | --- | --- | --- | --- |
| `START_PB` | `%IX0.0` | BOOL | operator | Start pushbutton (normally open) |
| `STOP_PB` | `%IX0.1` | BOOL | operator, normally closed | Stop pushbutton (normally closed), false while pressed |
| `ESTOP` | `%IX0.2` | BOOL | operator, normally closed | Emergency stop (normally closed), false while pressed |
| `MODE_SEL` | `%IX0.3` | BOOL | operator | Mode selector, true in auto and false in manual |
| `T1_LOW` | `%IX0.4` | BOOL | sensor | Feed tank low float, true when T1 is low |
| `T2_LOW` | `%IX0.5` | BOOL | sensor | Reactor low float, true when T2 is low |
| `T2_HIGH` | `%IX0.6` | BOOL | sensor | Reactor high float, true when T2 is high |
| `T2_OVERFLOW` | `%IX0.7` | BOOL | sensor | Reactor overflow float, true when T2 is about to overflow |
| `T3_HIGH` | `%IX1.0` | BOOL | sensor | Treated tank high float, true when T3 is high |
| `TURBIDITY` | `%IW0` | INT | sensor | Turbidity of the water in T2 (provisional scale, raw value = NTU) |

A float's tag is TRUE when the condition in its name is true. How each float is mounted and wired
to read that way is an open item ([control-rules.md](control-rules.md#open-items)).

## Outputs (7)

| Tag | Address | Type | Kind | Meaning |
| --- | --- | --- | --- | --- |
| `P1_FEED` | `%QX0.0` | BOOL | actuator | Feed pump, T1 to T2 |
| `P2_DECANT` | `%QX0.1` | BOOL | actuator | Decant pump, T2 through the filter to T3 |
| `AIR_PUMP` | `%QX0.2` | BOOL | actuator | Air pump, aerates T2 |
| `SLUDGE_VALVE` | `%QX0.3` | BOOL | actuator | Sludge drain valve (normally closed) |
| `LAMP_RUN` | `%QX0.4` | BOOL | indicator | Run lamp |
| `LAMP_FAULT` | `%QX0.5` | BOOL | indicator | Fault lamp |
| `BUZZER` | `%QX0.6` | BOOL | indicator | Alarm buzzer |

The emergency stop rule covers the actuators. The indicators may stay on while it is pressed
([safety-rules.md](../../docs/specs/safety-rules.md)).
