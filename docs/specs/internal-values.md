# Internal values of a ladder run (`internal-values.v1`)

- **Version:** 1 · **Status:** Accepted (2026-12-22) · **Phase:** F6 · **Consumed by:** web (ladder power
  flow, F6; reports F7, F8)
- **Source of truth for shapes:** `InternalValues` in [`apps/api/openapi.json`](../../apps/api/openapi.json)
- **Related:** [ADR-0019](../adr/0019-record-internal-values-for-display.md) ·
  [`ladder.v1`](ladder-model.md) · [`trace.v1`](trace-format.md) ·
  [`run-events.v1`](run-events.md) · [`sandbox-protocol`](sandbox-protocol.md) ·
  [spike F6](../spikes/f6-internal-values.md)

What a PLC held inside while a scenario ran: step bits, timers, counters, and its own copy of the I/O.
A trace records the plant's side only, so most rungs of a sequence cannot be drawn from it.

**For display only.** No verdict, report figure or agent decision reads this record. `trace.v1`, its hash
and the evaluator do not know about it.

## 1. What is recorded

For a program that has a ladder (`source_kind: "ladder"`), in every scenario of its runs:

- every I/O tag and variable of the ladder;
- `Q` and `ET` of every timer, `Q` and `CV` of every counter.

Values are read from the running PLC. They are never calculated. ST programs have no record.

At most **512** values and **4000 bytes** are read at once, so that one read is one answer of the runtime.
A larger ladder records the first ones in the order above; the rest are not recorded.

## 2. Shape

```json
{
  "version": 1,
  "scenario": "normal",
  "t_ms": [4, 54, 104],
  "values": [
    { "name": "MOTOR", "type": "BOOL", "values": [false, true, true] },
    { "name": "FEEDBACK_TMR.ET", "type": "TIME", "values": [0, 0, 50] }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `t_ms` | When each read was made, on the scenario's clock (`trace.v1` §3), strictly increasing. The times are not on the simulation steps |
| `values[].name` | The name as the ladder reads it |
| `values[].type` | `BOOL` (true or false), `INT` (whole number, raw register value for an I/O tag) or `TIME` (milliseconds) |
| `values[].values` | One value per entry of `t_ms` |

A read is complete or absent. A failed read leaves no entry, so there are no nulls. A name that is not in
`values` was not recorded.

## 3. Recording

- One read is asked for after each simulation step (50 ms), in a task of its own. The step loop never
  waits for it. If the last read has not finished, the step is skipped.
- A read that fails or takes over 1 s leaves a gap. After 40 failures in a row, or 3 lost connections,
  recording ends for that scenario. The run goes on and its result does not change.
- The runtime is untrusted ([ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md) §1). A frame is at most
  32 KiB, at most 8 frames are read per answer, and an answer counts only if it has exactly the size of
  what was asked. The client can only read: it has no way to force a variable.
- The worker checks every chunk again: the names it asked for, types, lengths, order of times, and at most
  24,000 reads (12,000 before B9) and 2,400,000 values per scenario. A record that breaks a rule is dropped whole and logged.
- A record that cannot be stored is logged and left out. The run is stored without it.

## 4. Lining the values up with the trace

The values and the plant's I/O are not read at the same moment. The spike measured how far they are apart
([§5 there](../spikes/f6-internal-values.md#5-time-gap)): an input change is in the reads about 52 ms after
the trace has it, because the PLC first has to poll it, and an output change about 2 ms after. A rung
that mixed the two can contradict its own coil when nothing is wrong. So:

1. **One rung, one moment.** Every value on the ladder, I/O tags included, comes from the same read.
2. **The read shown** is the one nearest in time to the trace cursor, at most **100 ms** away (reads are 50 ms
   apart, so one may be missing).
3. **No read that near:** the ladder shows the trace's I/O at the cursor, and "not recorded" for
   everything inside the PLC. A missing value is never drawn as off.
4. **Live**, the newest reads arrive a little after the I/O. Until they do, the last read is shown, for at
   most 1 s.

What this means for the reader:

- The trace and the ladder can differ for up to two samples around a change: the trace shows the plant's
  side, the ladder the PLC's side.
- A change that lasts less than one read (50 ms) may not be seen. A one-scan pulse usually is not.
- Values are those at the end of a scan. A rung that reads a value which a later rung changes in the same
  scan shows the later value.

## 5. Live

`run-events.v1` carries the reads as `internal_sample` events, at most 10 a second, sent about every 500 ms.
They carry **changes**, in `seq` order: the first event of a scenario names every value, later ones only
those that changed since the event before. A value that is constant within an event is sent once instead
of once per read.

Only the first **96** values of a ladder are sent live, which keeps live traffic below twice what it was. The
rest show "not recorded" until the run has finished and the stored record is read.

## 6. Endpoint

`GET /v1/runs/{run_id}/internal-values?scenario=<id>` returns the record. The run must belong to the
session's active organisation, as for the trace.

| Answer | When |
| --- | --- |
| `200` | The record, compressed when the request accepts gzip. It never changes |
| `401` | No session |
| `404` | Unknown run or another organisation's, or nothing was recorded: ST programs, runs from before F6, failed reads |
| `422` | `scenario` is missing or not a scenario id |

Stored compressed beside the trace in `run_internal_values`, deleted with the run, under the same
retention (B12).
