# ADR-0002: Use one monorepo with uv and pnpm workspaces

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

The system has a TypeScript front end and several Python components (API, worker, agent,
simulator, ladder compiler, PLC adapters) that share models and schemas and change together.
One developer maintains it.

## Options considered

1. **Separate repositories per component.** Clear boundaries, but cross-cutting changes need
   coordinated releases and shared schemas drift.
2. **One monorepo with language-native workspaces.** One pull request per change; shared
   schemas live once; CI tests everything together.

## Decision

One repository. Python components form a [uv](https://docs.astral.sh/uv/) workspace
(`apps/api`, `apps/worker`, `packages/*`) with one lockfile; the web app is a
[pnpm](https://pnpm.io/) workspace (`apps/web`, plus future `packages/ts-*`). JSON Schemas in
`schemas/` are the contract between the two languages; TypeScript types are generated from
them and from the API's OpenAPI document.

Tooling: Ruff and Pyright (strict) for Python; ESLint, Prettier and strict TypeScript for the
web app; pytest and Vitest for tests; GitHub Actions for CI.

## Consequences

- One `make check` runs everything; CI mirrors it.
- Package boundaries are enforced by dependencies between workspace members, not by
  repositories, so they need discipline in review.
- FastAPI's recommended type checker is ty; Pyright is kept for its maturity in strict mode
  and can be revisited.
