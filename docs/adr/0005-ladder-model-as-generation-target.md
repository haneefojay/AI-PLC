# ADR-0005: Generate a ladder model and compile it to Structured Text deterministically

- **Status:** Proposed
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

## Consequences

- `schemas/ladder.schema.json` is the first spec to write; agent, compiler and renderer
  depend on it.
- The compiler is ordinary code with exhaustive unit tests.
- Generation quality for step-bit sequences must be measured in the benchmark; if it is poor,
  revisit with a hybrid (sequence in ST, interlocks in ladder).
