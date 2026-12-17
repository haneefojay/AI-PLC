# ADR-0011: Hardwire the emergency stop on the reference rig

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

The wastewater treatment rig runs pumps, an air pump and a solenoid valve at 12 V DC. An
emergency stop that only exists as a PLC input depends on the laptop, the runtime, the USB
link and the program all working, which is not an emergency stop.

## Decision

Use a latching emergency stop with two contacts:

1. a normally-closed contact in series with the 12 V supply to the relay module and
   actuators, so pressing it removes power directly; and
2. a second contact wired to a PLC input, so the program knows the stop was pressed and
   resets its sequence safely.

Stop and emergency-stop inputs are wired normally closed so a broken wire reads as "stop".
The relay module uses 12 V coils, powered through the emergency-stop contact. Relay boot
behaviour (outputs during Arduino reset) is handled in the circuit design.

## Consequences

- The block diagram (revision 2) shows the hardwired contact; the circuit diagram follows it.
- The program's emergency-stop rule is still verified in simulation, as a second layer.
