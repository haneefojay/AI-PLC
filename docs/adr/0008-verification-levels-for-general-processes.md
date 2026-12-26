# ADR-0008: Verify arbitrary processes at three levels

- **Status:** Accepted for level 1 (2026-12-21). Accepted for level 2 (2026-12-25, B10).
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

The product must work for any process a user describes, not only for plants that have been
modelled in advance. Closed-loop verification needs a plant model to run against. For a
process nobody has modelled, there is nothing to simulate.

## Decision

Verification runs at the highest level available for the process:

1. **Specification checks (any process).** Compile, then run scripted input sequences against
   assertions derived from the confirmed I/O spec plus the fixed safety rules (emergency stop
   drops every actuator per the fixed safety rules, no conflicting outputs, interlocks hold, fail-safe defaults). No plant
   physics.
2. **Closed-loop simulation (composed plants).** The agent proposes a plant built from a
   library of tested components (tanks with level switches, pumps, valves, motors with run
   feedback, conveyors with photo-eyes, analog sensors). The user confirms the plant as they
   confirmed the spec. Simulation includes fault injection.
3. **Reference plants.** Hand-built plants (motor start-stop, tank fill and drain, wastewater
   treatment) with hand-written "golden" programs that must pass and known-bad programs that
   must fail. They validate the component library and anchor the benchmark.

The run report states which level was achieved.

## Consequences

- Every process gets some verification; well-modelled processes get the strongest.
- **Known limit:** at level 2 the AI helps build both the program and the plant it is tested
  on, so a shared misunderstanding could pass. Mitigations: plants use only tested
  components, the user confirms the plant, and safety assertions are fixed rules the agent
  cannot edit. The product claims "verified against the confirmed specification and plant
  model", never "proven correct".
- Hardware deployment uses target profiles (a tag-to-pin map per rig); any program whose I/O
  fits a profile can be deployed to it.
