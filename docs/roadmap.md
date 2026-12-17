# Roadmap

Planning horizon: from 17 December 2026 to the proposal seminar (expected late February 2027),
then through the progress seminars to the final report. Dates are targets, not commitments;
seminar dates will be confirmed by the department.

**Goal for the proposal seminar:** show a working system, not slides: describe a process,
watch the agent generate, compile and verify a program against a simulated plant with an
injected fault, and see the repaired result, including the wastewater reference plant in
simulation.

## Milestones

Each milestone ends with its exit criteria met, tests in CI and docs updated.

### M0 Foundation (17 to 21 Dec)

- Monorepo, tooling, CI, Git rules, local services, documentation and ADRs.
- **Exit:** `make check` passes locally and in CI; docs published.

### M1 PLC toolchain spike (22 Dec to 4 Jan)

Validates the assumptions everything else rests on (ADR-0003, ADR-0004).

- Run OpenPLC Runtime v4 in Docker at a pinned version.
- Compile a hand-written start-stop program with STruC++ and upload it to the runtime from our
  own code (no Editor). Start, stop and read I/O.
- Confirm whether the runtime can poll an external Modbus TCP slave (a tiny Python plant).
- Check STruC++ and runtime licence terms for a hosted product.
- **Exit:** a pytest integration test runs the start-stop program against a Python plant and
  asserts on the trace; ADR-0003/0004 confirmed or superseded (fallback: OpenPLC v3).

### M2 Simulation engine and first plants (5 to 18 Jan)

- Write the specs first: `schemas/plant.schema.json` and `docs/specs/plant-format.md`.
- Engine with fixed time step, trace recording, operator actions and fault injection.
- Component library v1: motor with run feedback, tank with level switches, pump, valve,
  analog level/turbidity sensor.
- Reference plants: motor start-stop with E-stop; tank fill and drain.
- Golden programs pass every assertion; known-bad programs fail.
- **Exit:** both reference plants verified by golden and known-bad programs in CI.

### M3 Agent loop and worker (19 Jan to 1 Feb)

- Specs: `docs/specs/agent-tools.md`, `docs/specs/safety-rules.md`.
- Provider adapters (Anthropic and OpenAI), tool registry, loop controller, run log
  (ADR-0006, ADR-0012). Structured Text generation first.
- Queue library chosen (follow-up to ADR-0007); worker executes runs in a sandbox container.
- Verification level 1 (specification checks) for any process (ADR-0008).
- Database models and migrations; per-user limits and global budget cap.
- **Exit:** from a CLI, a plain-English description of the tank process produces a verified
  program in at most five rounds, with a stored run log.

### M4 Web app v1 (26 Jan to 15 Feb, overlaps M3)

- Design system proposed and approved (see the `ai-plc-ui` skill); application shell.
- Authentication with a managed provider; projects and runs.
- Flow: describe process, review and confirm I/O spec, watch the run live (stages, trace,
  plant view), read the report, open the ST editor.
- **Exit:** the full flow works in the browser for the two reference plants.

### M5 Ladder model (9 to 22 Feb)

- Spec: `schemas/ladder.schema.json` (written first, ADR-0005).
- Ladder-to-ST compiler with exhaustive unit tests; agent switched to emit the ladder model.
- SVG ladder renderer with live power flow and ST cross-highlighting.
- **Exit:** generated programs display as ladder and ST that always match.

### M6 Proposal seminar readiness (16 to 28 Feb)

- Wastewater treatment reference plant (sequencing batch reactor) in simulation with its
  control rules as assertions.
- Benchmark v0: 10 tasks across the reference plants, run with and without the loop.
- Demo script, recorded backup video, slides and proposal document.
- **Exit:** rehearsed demo; benchmark v0 numbers in the slides.

### After the proposal seminar

| Milestone | Scope |
| --- | --- |
| M7 Hardware rig and deploy | Parts bought and rig built; Mega Modbus firmware; hardware profile for the rig; deploy with on-site approval and audit log (ADR-0009, ADR-0011); bench checklist |
| M8 Evaluation | Benchmark of 20 to 30 tasks; both providers; loop versus no loop; PLCopen XML export with CODESYS import test; verification level 2 (composed plants) |
| M9 Public beta | Hosting, error tracking, security review, terms and privacy notice, tuned usage limits; invite outside testers |
| M10 Final report | Results chapter from benchmark and hardware tests; final demo |

## Academic track (in parallel)

| Item | Needed for | Status |
| --- | --- | --- |
| Block diagram | Proposal | Done (revision 2) |
| Circuit diagram and pin-by-pin connection plan | Proposal | Next |
| Proposal document | Proposal seminar | After M3 |
| Slides | Proposal seminar | M6 |
| Parts quotes from two sellers per item | Hardware purchase | Before M7 |

## If time runs short, cut in this order

1. PLCopen XML export and CODESYS import (keep `.st` export).
2. Ladder editing (keep read-only ladder view).
3. Second AI provider in the benchmark (benchmark one provider, keep the adapter).
4. Hosting and public beta (demo locally).
5. Verification level 2 for arbitrary processes (keep level 1 and the reference plants).

Never cut: the verification loop, fault injection, the safety rules, the wastewater reference
plant, and the hardware deployment.
