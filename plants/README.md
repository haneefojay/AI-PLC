# Plants

Reference plant definitions, one directory per plant. Each plant has a definition file
(format: `docs/specs/plant-format.md`, schema: `schemas/plant.schema.json`, both planned for
phase B2), a golden program that must pass every assertion, and known-bad programs that
must fail.

| Plant | Exercises | Phase |
| --- | --- | --- |
| `motor-start-stop` | Latching, E-stop, interlocks | B2 |
| `tank-fill-drain` | Level switches, timers, alarms | B2 |
| `wastewater-sbr` | Pump sequencing, timed aeration, settling, overflow alarm, desludge; matches the hardware rig | B7 |
| `bottling-line`, `traffic-junction` | Counters, timed state machines | Stretch |
