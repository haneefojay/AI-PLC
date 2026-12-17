# ADR-0001: Record architecture decisions

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

The project is both a final-year engineering project, which must be defended chapter by
chapter, and a product that will be maintained after it. Decisions made early (runtime,
compiler, agent design, queueing) shape everything later and need a written rationale.

## Decision

Record significant technical decisions as Architecture Decision Records in `docs/adr/`, using
a lightweight [MADR](https://adr.github.io/madr/) format (`0000-template.md`). Records are
numbered, never renumbered, and not edited after acceptance except for their status; a new
record supersedes an old one.

## Consequences

- The methodology chapter can cite the ADRs directly.
- Reviewers can see why an alternative was rejected without re-arguing it.
- Small cost per decision; trivial or easily reversed choices do not need an ADR.
