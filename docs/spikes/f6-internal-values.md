# Spike F6: read a program's internal values while a scenario runs

- **Date:** 2026-12-22 · **Phase:** F6 · **Outcome:** **passed**, every limit is met
- **Supports:** [ADR-0019](../adr/0019-record-internal-values-for-display.md), whose §3 set the limits
  before anything was measured
- **Environment:** the cloud development container (4 CPUs, Docker), OpenPLC Runtime v4.4.1 as pinned.
  Two or three runs side by side. Not measured on the laptop

## Question

A ladder's power flow needs step bits, timers and counters, which a trace does not hold. Can we read them
from the running PLC without changing what the PLC, the plant or the verdict does?

## 1. The debug interface

Read from the pinned image; upstream documents only that it exists.

- Socket.IO over a WebSocket, namespace `/api/debug`, opened with the same token as the REST API.
- A request is the event `debug_command` with `{"command": "<bytes as hex>"}`; the reply is
  `debug_response` with `{"success": true, "data": "<bytes as hex>"}`. **The bytes must be separated by
  spaces**: without them the runtime reads something else and answers status `0x81`.
- A command is at most 8191 characters and a reply at most 4096 bytes.
- `0x44` reads a list: the count, then one array and element index per variable. The reply has a ten-byte
  header (command, status `0x7E`, last index, scan counter, size) and the values, little-endian. `TIME` is
  64-bit nanoseconds. Variables the runtime cannot read are skipped, so a reply of another size than
  asked cannot be trusted.
- `0x42` **forces** a variable. The client has no code that can send it.
- The compiler already writes the indexes: `debug-map.json` lists each variable's path, type and place.

## 2. Method

- **Verdicts:** every golden and known-bad ST program of both reference plants, all scenarios, three times
  with recording and three times without: 72 runs. Every variable of the program was recorded.
- **Scan:** a test program that counts its scans on an output, with 4 recorded values and with 404, six runs of
  each with and without recording.
- **Lining up:** the golden ladder of each plant, three times with recording.
- The runs used the driver and the client that ship (sandbox image 0.4.0), not a copy.

## 3. Results against the limits

| Limit (ADR-0019 §3) | Recording off | Recording on | Met |
| --- | --- | --- | --- |
| Scan rate within 1 % | 49.98 to 50.03 scans/s | 49.95 to 50.00 scans/s | Yes |
| Longest gap inside the spread of the off runs | 4 scans in a 50 ms step, all runs | 4, all runs | Yes |
| Modbus requests within 2 % | reference | 99.90 to 100.07 % per scenario | Yes |
| No more late simulation steps | 0 in 126 scenarios | 0 in 126 scenarios | Yes |
| Identical assertion results | 42 groups of program and scenario, 3 runs each | same results in all 42 | Yes |
| Golden traces equivalent | | 63 of 63 pairs of on and off | Yes |
| Compressed record at most twice its trace | | median 0.42, largest 1.50 | Yes |
| Live traffic at most doubles (added at most 1.0 times) | | median 0.24, largest 0.44; 0.78 for the program with 404 values | Yes, after a change |

The largest record, 1.50, is the scan program with 404 values. No read failed.

**Live traffic first missed its limit.** Sending every value added at most 0.80 times the old traffic for the
reference programs, but 7.42 times for the program with 404 values. Live events now carry only the values
that changed, and at most 96 values. The figures above come from the recorded reads put through that code.

## 4. What went wrong on the way

The first measurements used a separate test driver, and it had two defects. Both are kept here because they
missed limits.

- **Modbus requests rose by 30 %.** After each scenario the test driver waited 10 s for its connection to
  close, while the PLC went on polling. Requests per scan were equal. The client now waits 0.2 s at most.
- **Three late simulation steps with recording, none without**, in 15 runs. The limit allows no increase.
  It was always the first step of a run: the test driver loaded its WebSocket library at that moment,
  inside the step loop. The shipped driver loads it at start-up. The limits were not changed; the
  comparison was stopped and run again from the start with the shipped driver.

## 5. Time gap

Measured over all 159 scenarios with recording, with one read after each 50 ms step:

| | 5 % | Median | 95 % | Largest |
| --- | --- | --- | --- | --- |
| Between two reads | 49 ms | 50 ms | 51 ms | 61 ms |
| An input change is in the reads after the trace has it | 52 ms | 52 ms | 52 ms | 60 ms |
| An output change is in the reads after the trace has it | 2 ms | 2 ms | 2 ms | 10 ms |

The gap is steady and bounded. An input is one step late because the PLC has to poll it first. In 9 scenarios
an output changed before the first read (52 ms), and one input pulse of 50 ms was not seen at all.

**Two ways to line them up were compared** on the golden ladders: does the power that reaches a coil agree
with the coil?

| Values used for a rung | Contradictions in 16,920 rung drawings |
| --- | --- |
| I/O from the trace, the rest from the nearest read | 36 |
| Everything from the nearest read | 0 |

So a rung is drawn from one read, its I/O tags included. The rule is in
[`internal-values.v1` §4](../specs/internal-values.md#4-lining-the-values-up-with-the-trace).

## 6. Limits of this result

- A change shorter than the 50 ms between reads can be missed.
- The interface belongs to the pinned runtime version. Check the protocol, and run
  `test_ladder_values.py` on the real sandbox, at every runtime upgrade.
- Measured on one machine. A slower one may miss reads; the ladder then says "not recorded".
