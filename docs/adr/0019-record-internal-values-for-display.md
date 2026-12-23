# ADR-0019: Record a ladder's internal values for display only

- **Status:** Accepted (2026-12-22): the spike in §3 met every limit
- **Date:** 2026-12-22
- **Deciders:** Ojutalayo Haneef Abiola
- **Related:** [ADR-0003](0003-strucpp-and-openplc-runtime.md) (runtime),
  [ADR-0005](0005-ladder-model-as-generation-target.md) (ladder model),
  [ADR-0016](0016-run-sandbox-and-trace-storage.md) (sandbox and trace storage)
- **Evidence:** [spike F6](../spikes/f6-internal-values.md)

## Context

F6 shows a ladder with its power flow: which contacts pass, which coils are on, at the moment under
the trace cursor. A trace (`trace.v1`) records the plant's I/O only. Step bits, timer outputs and
elapsed times (`T1.Q`, `T1.ET`) and counter values are internal to the PLC, so most rungs of a
sequence cannot be drawn from a trace.

The trace is also the evidence for the verdict. Its hash is stored with the outcome and the worker
judges every trace again (ADR-0016). Anything added for display must not weaken that.

The pinned OpenPLC runtime has a debug interface that reads variables by index, and our compiler
output already holds the matching variable map. Whether reading it disturbs a run is not known.

## Options considered

1. **Read the internal values from the runtime during a run and record them.** True values. Needs a
   protocol client, more storage, and proof that reading does not disturb the scan.
2. **Evaluate the ladder in the browser from the recorded I/O.** No backend work. But samples are
   50 ms apart and a scan is 20 ms, so timers, counters and step bits would be guesses that can
   disagree with the PLC, on a screen that explains why a program failed.
3. **Show recorded I/O only.** Honest and cheap, but most of a sequence stays dark.

## Decision

Option 1, under these conditions. Option 2 is not used.

### 1. "Not recorded" is a state of its own

It is built first. Older runs, failed reads and gaps use it. A missing value is never drawn as off,
or as a contact without power.

### 2. What is recorded and what is worked out

- Tag, timer and counter values are always recorded, never calculated.
- Power along a rung is worked out from the recorded values with the rules of
  [`ladder.v1`](../specs/ladder-model.md) §2. Where a value it needs is missing, that part of the rung
  shows "not recorded".

### 3. The spike decides

These limits were set before anything was measured.

| Question | Limit |
| --- | --- |
| Is the 20 ms scan undisturbed? | A test program counts its scans on an output. The rate with recording on is within 1 % of the rate with it off, and the longest gap is inside the spread of the runs with it off |
| Is Modbus undisturbed? | Request count within 2 %, and no more late simulation steps |
| Are the verdicts the same? | Every golden and known-bad program of both reference plants, three times on and three times off: identical assertion results, and golden traces equivalent under the determinism rule of [`trace-format.md`](../specs/trace-format.md) |
| What does it cost? | The compressed record is at most twice the size of its trace. Live traffic at most doubles |
| How far apart are the values and the I/O? | The gap is measured and bounded, so that a rule for lining them up can be written |

If a limit is missed, this ADR becomes Rejected, F6 ships option 3, and option 1 is recorded as
deferred with what failed.

**Result:** every limit is met. Two were missed on the way, by a separate test driver and by the first form
of the live events. The limits were not changed; the causes were fixed and measured again
([spike §3 and §4](../spikes/f6-internal-values.md#3-results-against-the-limits)).

### 4. A separate, display-only record

- `trace.v1`, its hash and the evaluator do not change. No verdict ever reads the new record.
- If a read fails, the run continues and its result does not change.
- The values and the I/O are read at slightly different moments. The measured gap sets a rule in the
  spec for lining them up, so that a rung does not look contradictory when nothing is wrong.

### 5. The runtime's replies are untrusted

The runtime executes the user's program (ADR-0016 §1). Its debug replies are a second surface the
untrusted side can reach, after Modbus. They are parsed with limits on size, count, type and time.

## Consequences

- **Easier.** An engineer sees the step, the timer and the contact that stopped a sequence. Reports (F7,
  F8) can use the same record.
- **Harder.** A protocol client tied to the pinned runtime, re-checked at every runtime upgrade. One
  more table that grows with runs, under the same retention as traces (B12).
- **We would know this was wrong** if a verdict ever differed with recording on, or if a runtime
  upgrade changed the debug interface often.
