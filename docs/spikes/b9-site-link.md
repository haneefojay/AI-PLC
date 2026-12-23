# Spike B9: the serial link, stops, restarts, drift and long traces

- **Date:** 2026-12-23 · **Phase:** B9 · **Outcome:** **passed**, with three facts that shape the design
- **Supports:** [ADR-0020](../adr/0020-verify-rig-times-in-real-time.md),
  [ADR-0021](../adr/0021-deploy-on-site-with-a-fail-safe-board.md)
- **Environment:** the cloud development container, OpenPLC Runtime v4.4.1 as pinned. The board was a small Modbus RTU
  slave in Python on a pseudo-terminal, given to the container as `/dev/ttyRIG`. **No Arduino was used**: what depends
  on real USB hardware is listed in §7

## 1. The serial link works

The runtime's `modbus_master` plugin takes a device of `type: "SLAVE"` with `transport: "rtu"`:

```json
{ "type": "SLAVE", "transport": "rtu", "serial_port": "/dev/ttyRIG", "baud_rate": 115200, "parity": "N",
  "stop_bits": 1, "data_bits": 8, "timeout_ms": 500, "slave_id": 1, "io_points": [] }
```

With a 50 ms cycle, the longest gap between two reads and between two writes was 50 ms. Coils are written in every
cycle, also when nothing changed, so a board can use the writes as a sign of life.

## 2. What the board hears when something stops

| Event, with a pump on | What reached the board |
| --- | --- |
| `stop-plc` | All outputs off for about 0.5 s, then silence. The call returned in 0.02 s |
| Runtime killed | Silence for about 1.2 s, then the restarted program with every output off |
| Runtime container restarted | Silence for about 3.1 s, then the same |
| Board mute, runtime alive | Four tries of 500 ms for each request. After 2 s the runtime sent its **old command, pump on**. All off came after about 6 s |

- The runtime does not keep writing old outputs after a stop.
- **When it crashes it says nothing**, so a board without its own time limit would keep the pump running.
- **A returning link brings old commands first.** A board that only waits for the next command would start the pump
  again. It has to stay off until the program has reset.

## 3. A stopped program comes back

The runtime starts its last program when it boots, also when that program had been stopped before. After a stop and a
container restart it was `RUNNING` and polling the board again.

Loading an empty program with no Modbus devices after the stop solves it. The upload took 3.3 s and left the runtime
`STOPPED`. After a restart the runtime ran the empty program and sent the board nothing.

## 4. The runtime does not report the link

A failed read or write appears in the log, a recovery does not, and a port that cannot be opened appears only in the
container's output. The state stays `RUNNING` throughout. The status must therefore come from the inputs: a normally
closed contact that reads closed proves that the board answers.

## 5. Long scenarios

| Measured | Result |
| --- | --- |
| `TON` of 60 s, 300 s and 600 s against the wall clock | Fired after 60.04 s, 300.05 s and 600.08 s, including up to 50 ms of our own polling |
| Trace of 24,000 samples with 40 signals | 5.5 MB as JSON, 0.17 MB compressed |
| Reading and judging that trace | 0.07 s and 0.16 s, 130 MB of memory |

No process-time window has to be wider because of drift. The trace fits the limits of
[ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md) (64 MiB a trace, 256 MB for the driver) unchanged.

## 6. Afterwards: the firmware without an Arduino

Added at the end of B9, once the firmware existed:

- The runtime polled the firmware's logic over a serial line (a pseudo-terminal, 115200 baud, every 20 ms) for 30 s
  without a loss.
- The program compiled for the ATmega2560 ran in the emulator simavr 1.6, with test-only pins. Every output was off
  before its pin became an output. It stayed latched for a command with a pump on, was released after the zeros, switched
  off after 495 ms of silence, and did not obey the old command when it came back.
- The Arduino tool `arduino-cli` compiled the sketch as the Arduino IDE does: 6.7 kB of program, 0.9 kB of memory.

## 7. Open until there is an Arduino

- **Reset when the port opens.** Opening the USB serial port of a Mega usually resets it. The runtime closes and opens
  the port again after each failed request. If the first request arrives while the bootloader still runs, it fails, and
  the board could reset again and again. The serial test ([guide](../guides/rig-serial-test.md)) looks for this first. The
  known cures are a 10 µF capacitor between RESET and GND, fitted after the firmware is loaded, or `stty -hupcl`.
- Whether Docker on Windows 11 can use the port through `usbipd-win`.
- Timing and errors on a real cable next to a running pump.
