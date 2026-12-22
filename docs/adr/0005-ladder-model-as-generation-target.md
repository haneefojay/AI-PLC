# ADR-0005: Generate a ladder model and compile it to Structured Text deterministically

- **Status:** Accepted (2026-12-22, at the start of B6, with the two additions below)
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

The product shows both Structured Text and a ladder diagram, and they must never disagree.
Two-way editing of free-form ladder is the hardest problem in this space. Sequential
processes (such as the wastewater batch cycle) are often written in ST as a `CASE` state
machine, which has no meaningful ladder view; if the model writes ST directly, the flagship
demo's ladder view would be a single opaque block.

## Options considered

1. **Model writes ST; ladder is decompiled from ST.** Natural for the model, but decompiling
   arbitrary ST to ladder is unsolved in general.
2. **Model writes a ladder model (JSON); our compiler produces ST.** The model's output is
   validated against a schema; ladder and ST cannot disagree because ST is derived.
   Sequences use classic step-bit patterns (set/reset step coils with timers), which is how
   ladder programmers write sequences.

## Decision

Option 2. The ladder model (rungs as trees of series and parallel branches; NO/NC contacts;
normal, set and reset coils; TON/TOF/TP timers; CTU/CTD counters; comparisons) is the
generation target. Free-form ST blocks are allowed only where ladder is unsuitable (analog
scaling, maths) and are shown as ST blocks in the ladder view. Structured Text remains the
artifact that is compiled, verified, exported and deployed.

### Additions agreed on acceptance (2026-12-22)

1. **ST blocks are for analog scaling and maths only.** In an agent-generated program an ST block
   never contains a sequence and never writes an actuator output. The validator enforces this, so
   it does not depend on the prompt. The same rule applies to a ladder model that a person edits:
   logic that needs more is saved as a Structured Text program. Hand-written ST programs stay
   supported and are shown as they are.
2. **The fallback order is fixed.** If the measured quality of step-bit sequences is poor, the first
   fallback is a *sequence element* in the ladder model (steps and transitions) that our compiler
   expands into rungs, so the ladder view stays complete. The hybrid (sequence in ST, interlocks in
   ladder) is the last resort.

## Consequences

- `schemas/ladder.schema.json` is the first spec to write; agent, compiler and renderer
  depend on it.
- The compiler is ordinary code with exhaustive unit tests.
- Generation quality for step-bit sequences must be measured in the benchmark; if it is poor, the
  fallback order above applies.
- An INT actuator (for example a valve position) cannot be written by an ST block, so the ladder
  model needs a rung output that moves a value (`move` in the specification).
