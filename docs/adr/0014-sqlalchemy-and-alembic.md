# ADR-0014: Access Postgres with SQLAlchemy 2 and migrate with Alembic

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

B3 creates the first database tables (identity, tenancy, projects); every later phase adds
more. The API and the worker are asyncio applications type-checked with pyright in strict mode.
The API publishes its contracts from Pydantic models into the OpenAPI document, which the web
app's types are generated from, so what a response exposes must be deliberate.

## Options considered

1. **SQLModel + Alembic.** One class is both the table and the Pydantic model; less code. It
   wraps SQLAlchemy and still needs Alembic for migrations. Async support and strict typing are
   thinner, and sharing a class between storage and contract makes it easy to expose a column
   (a password hash, a token hash) by accident. The `fastapi` skill prefers SQLModel; this is a
   deliberate exception, recorded here.
2. **SQLAlchemy 2 + Alembic.** Typed ORM (`Mapped[]`, `mapped_column`), first-class asyncio
   (`AsyncEngine`, `AsyncSession`) with psycopg 3, the most mature migration tool. Storage
   models and API schemas are separate classes.

## Decision

Option 2.

- SQLAlchemy 2 typed declarative models in `packages/core` (`aiplc_core.db`), async engine with
  the psycopg 3 driver (`postgresql+psycopg://`, already the form of `AIPLC_DATABASE_URL`), one
  `AsyncSession` per request.
- Conventions: a fixed constraint naming convention, UUIDv7 primary keys generated in the
  application, `timestamptz` columns, `created_at`/`updated_at` on every table, `archived_at`
  where a record can be archived, indexes led by `organization_id` on tenant-owned tables.
- Alembic migrations live in `packages/core/migrations`, every migration has an `upgrade` and a
  `downgrade`, and the test suite runs up, down and up again.
- API request and response models stay Pydantic classes in `apps/api`; services map between
  them and the ORM.

## Consequences

- A little more code per resource (model plus schema); in exchange nothing reaches the
  contract unless a schema names it.
- Strict typing works across services and queries.
- psycopg 3 is LGPL-3.0; we use it unmodified as a library, recorded in
  [`third-party.md`](../architecture/third-party.md).
