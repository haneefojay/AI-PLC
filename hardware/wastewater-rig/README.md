# Wastewater treatment rig

Physical reference plant: a small sequencing batch reactor (feed, aerate, settle, decant,
desludge) on 12 V DC, controlled by the verified program through the Arduino Mega I/O board.
Synthetic wastewater only (tap water with kaolin or fine clay).

- [`control-rules.md`](control-rules.md): the control rules and the check that proves each one
- [`io-map.md`](io-map.md): tags and addresses, generated from the plant definition

The simulated rig is the reference plant [`wastewater-rig`](../../plants/wastewater-rig/plant.yaml). A program is
written and tried on [`wastewater-sbr`](../../plants/wastewater-sbr/plant.yaml), the same rig with a 20-second cycle.

Planned contents:

- `block-diagram/`: system, software and prototype control block diagrams (revision 2 done)
- `circuit/`: schematic and pin-by-pin connection plan (next)
- `bom.md`: parts list with quotes (prices recorded only from real quotes)
- `bench-checklist.md`: per-I/O checks, E-stop, deploy, recovery after power loss

Safety essentials: 12 V DC only near water; electronics in a closed box above the water line;
fused supply; flyback diodes on every pump and valve; hardwired emergency stop that cuts
actuator power (ADR-0011); drip tray.
