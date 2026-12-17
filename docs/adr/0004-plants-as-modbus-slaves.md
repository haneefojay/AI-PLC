# ADR-0004: Model every plant as a Modbus slave polled by the PLC

- **Status:** Accepted (validated in B1, 2026-12-17)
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

Option 2. Each plant is a Modbus slave (TCP for simulated plants, RTU for the rig's I/O board)
and the runtime's `modbus_master` plugin polls it. The plant's I/O map *is* the program's
located variables:

| Modbus table | Function code | Address `n` (offset 0) | IEC location |
| --- | --- | --- | --- |
| Discrete inputs | FC 2 (read) | `n` | `%IX(n div 8).(n mod 8)` |
| Coils | FC 15 (write) | `n` | `%QX(n div 8).(n mod 8)` |
| Input registers | FC 4 (read) | `n` | `%IW n` |
| Holding registers | FC 16 (write) | `n` | `%QW n` |

The program upload carries the device list (`conf/modbus_master.json`), so the plant a program
talks to is chosen per run, not baked into the runtime. Polled points use
`error_handling: "set-to-zero"`: a plant that stops answering reads as all-off.

## Validation (B1)

Spike [`docs/spikes/b1-openplc-v4.md`](../spikes/b1-openplc-v4.md) §4–5: Runtime v4.4.1 polled
our own Modbus TCP slave; `START_PB` on discrete input 0 drove `MOTOR` on coil 0 in 0.06 s and
`ESTOP` dropped it in 0.12 s. The bit mappings were exercised for inputs 0–3 and coils 0–1; the
register mappings are supported by the plugin but first exercised in B2. The integration test
`packages/plc/tests/integration/test_runtime_e2e.py` repeats the check on every CI run. The
fallbacks (the runtime's own Modbus server, OpenPLC v3) are not needed.

## Consequences

- "Interchangeable plants" is a property of the architecture, not a convention.
- Each plant (simulated or physical) is described by one I/O map that both the simulator and
  the firmware are generated from or checked against.
- The test plant and the Modbus master agree on one function-code and offset convention, so
  B2's simulator and B9's firmware are checked against the same table.
