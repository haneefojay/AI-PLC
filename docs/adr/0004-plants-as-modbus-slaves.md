# ADR-0004: Model every plant as a Modbus slave polled by the PLC

- **Status:** Proposed (to validate in M1)
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

The same verified program must run unchanged against the simulator and against the physical
rig. On the rig, the Arduino Mega I/O board is a Modbus RTU slave that the soft PLC polls. If
the simulator connects differently (for example as a Modbus client writing into the PLC's own
registers), the I/O addressing differs between simulation and hardware, and inputs that a
Modbus client cannot write (discrete inputs) need workarounds.

## Options considered

1. **Simulator as a Modbus client of the runtime.** Simple to start, but inputs and outputs
   map to different address ranges than on hardware.
2. **Simulator as a Modbus slave the runtime polls (TCP), mirroring the I/O board (RTU).**
   Identical I/O map in both cases; the runtime cannot tell the plants apart.

## Decision

Option 2, pending confirmation that Runtime v4 can poll external Modbus slave devices (its
plugin driver system suggests it can; unverified). If it cannot, use the runtime's own Modbus
server with a documented address mapping, or fall back to OpenPLC v3's slave-device support
(see ADR-0003).

## Consequences

- "Interchangeable plants" is a property of the architecture, not a convention.
- Each plant (simulated or physical) is described by one I/O map that both the simulator and
  the firmware are generated from or checked against.
