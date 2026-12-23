# ADR-0020: Verify the rig's real process times in real time, as a long run on a plant of its own

- **Status:** Accepted (2026-12-23)
- **Date:** 2026-12-23
- **Deciders:** Ojutalayo Haneef Abiola
- **Related:** [ADR-0009](0009-deploy-through-runtime-adapter.md) (only a verified program is deployed),
  [ADR-0016](0016-run-sandbox-and-trace-storage.md) (amended here for long runs)
- **Evidence:** [spike B9](../spikes/b9-site-link.md)

## Context

A cycle of the wastewater rig takes 10 to 15 minutes. The reference plant `wastewater-sbr` runs a cycle in
about 20 s, so a program verified on it holds times the rig cannot use. Process times are part of the program:
changing one makes a new program version, which must pass verification before it can be deployed.

The PLC runtime has a real scan cycle, so a scenario takes as long as it lasts. A scenario may last 120 s and a run
one hour. The rig's scenarios need about 90 minutes in all.

## Options considered

1. **A second plant with the rig's times, verified in real time.** Slow, and the result is about exactly the program
   and the times that run on the rig.
2. **Keep the short times and multiply them at deployment.** Rejected: the deployed program would not be the one
   that passed.
3. **Run the PLC faster than real time.** The runtime has no such mode. A stand-in PLC would prove something about
   the stand-in.

## Decision

Option 1.

### The plant

- `plants/wastewater-rig` has the I/O, interlocks, faults and control rules of `wastewater-sbr`, with the rig's times.
  Its volumes, flows and settling values are **provisional until they are measured on the built rig**. Changing one
  makes a new plant version, and a program must pass again before it can be deployed.
- It names the plant it stands for: `rig_time_of: wastewater-sbr`. This field alone raises the limits of a scenario,
  to 1,200 s and 24,000 samples at the same 50 ms step.
- The field is accepted **only for plants in the repository**. A user's plant, a composed plant or a benchmark task
  with it is refused.
- When the plants load, a rig-time plant is compared with its base. The I/O map, the interlocks and the timing must be
  equal, and **no safety tolerance may be longer** than in the base plant. The E-stop bound stays at 150 ms.
- The agent, the specification stage and the benchmark never use it. The agent works on `wastewater-sbr`.

### The run

- **Same logic first.** A run on a rig-time plant starts only when the project has a program version that passed on the
  current version of the base plant and has the same logic. Two programs have the same logic when only the values of
  their named times differ; comments are ignored. The check happens before the run is stored.
- **Its own lane.** Long runs have their own stream, their own worker process, a time limit of two hours and a quota of
  one per user. They never delay another run.
- **Shortest scenario first, and stop at the first failure.** Each trace is judged when it arrives. A failure ends the
  run `failed`; the scenarios that did not run are reported as not run. `passed` still needs every scenario and trace.
  The database enforces both.

## Consequences

- A change of one process time costs about 90 minutes of verification.
- A failed long run may not show every fault of the program, only the first. Short runs on the base plant show them all.
- **Candidate: run the scenarios of one run in parallel**, in several sandbox pairs. It would cut 90 minutes to about 15
  with six pairs. It needs more memory than the laptop has, and a decision on how one run holds several sandboxes.
- We would know this was wrong if long runs often fail because of the machine they run on (late steps) and not because
  of the program.
