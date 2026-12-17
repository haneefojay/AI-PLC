# Plants

Reference plant definitions, one directory per plant. Each plant has a definition file
(format: `docs/specs/plant-format.md`, schema: `schemas/plant.schema.json`, both planned for
milestone M2), a golden program that must pass every assertion, and known-bad programs that
must fail.

| Plant | Exercises | Milestone |
| --- | --- | --- |
| `motor-start-stop` | Latching, E-stop, interlocks | M2 |
| `tank-fill-drain` | Level switches, timers, alarms | M2 |
| `wastewater-sbr` | Pump sequencing, timed aeration, settling, overflow alarm, desludge; matches the hardware rig | M6 |
| `bottling-line`, `traffic-junction` | Counters, timed state machines | Stretch |
