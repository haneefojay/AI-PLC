# ADR-0010: Build a product-grade baseline from the start

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola
- **Amended by:** [ADR-0013](0013-own-authentication-service.md) (authentication bullet)

## Context

The project will be shown publicly and opened to outside testers, then commercialised.
Retrofitting accounts, tenancy, isolation and cost controls later is expensive and risky,
especially when the product executes AI-generated code and spends money on AI calls per run.

## Decision

From the first features:

- **Authentication** with a managed provider (Clerk or Supabase Auth; chosen in B3, ADR-0013).
  *Superseded by [ADR-0013](0013-own-authentication-service.md) (2026-12-17): authentication is
  our own service inside the API, not a managed provider.*
- **Tenancy:** every record belongs to a user and an organisation.
- **Isolation:** each run executes in a short-lived container with no network, CPU, memory
  and time limits, a non-root user and a read-only filesystem except a scratch directory.
- **Cost control:** per-user limits on runs and AI spend, plus a global monthly budget cap.
- **Observability:** structured logs from the start; error tracking (Sentry) before the beta.

Before the public beta (B12): hosting, terms of use and privacy notice, an internal security
review, and clear labelling of generated programs as drafts.

## Consequences

- Roughly a week of extra foundation work, accepted in exchange for not rebuilding later.
- Final-year deliverables take priority if time is short (see the roadmap's cut list).
