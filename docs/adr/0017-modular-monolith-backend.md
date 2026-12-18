# ADR-0017: Organise the backend as a modular monolith

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Ojutalayo Haneef Abiola

## Context

The repository is a monorepo ([ADR-0002](0002-monorepo-with-uv-and-pnpm.md)): how the
*repository* is organised (apps, packages). This ADR is about how the *backend code* is
organised inside it. The two are independent: a monorepo can hold a layered backend or a modular
one.

After B3 the backend is a hybrid:

- **The engines are already modular.** `aiplc_plc` (compiler, runtime adapter), `aiplc_simulator`
  (plants, traces, assertions), `aiplc_ladder` and `aiplc_agent` are separate packages with clear
  boundaries and no web or database code.
- **The product features are split by layer, not by feature.** Accounts, organisations and
  projects are spread across two packages and several folders:
  - `apps/api/src/aiplc_api/routes/*.py`: every route file, with its request and response
    schemas written inline;
  - `apps/api/src/aiplc_api/deps.py`, `services.py`, `security.py`: request dependencies, the
    service container and cookie helpers for all features at once;
  - `packages/core/src/aiplc_core/db/models.py`: every table of every feature in one file;
  - `packages/core/src/aiplc_core/identity/`, `tenancy.py`, `authz.py`, `projects.py`: the logic;
  - `packages/core/src/aiplc_core/mail/templates/`, `registry.py`: every feature's email templates
    and jobs in one place.
- **Identity and organisations depend on each other.** Registration creates a personal
  organisation and its owner membership (`identity/accounts.py`), and removing a member clears
  the active organisation on that person's sessions (`tenancy.py`). Each imports the other's
  tables.

This works at today's size (three product areas, about 5,800 lines). The roadmap adds runs (B4),
the agent (B5), exports (B8), deployments (B9), composed plants (B10), evaluation (B11) and
administration and usage limits (B12). Under the current layout, `models.py` and `routes/` grow
into long flat lists, nothing stops one feature reading another's tables, and splitting a part
out later (deployments is the likely candidate: it talks to hardware on site) would mean
untangling code first. Runtime scalability is not the issue: the API is stateless, sessions live
in Postgres, heavy work runs in workers, and more API and worker processes can be added without
code changes. The issue is how well the *codebase* scales with features and contributors.

## Options considered

1. **Keep the layered structure.** No work now. Rejected: every new phase adds to shared files,
   boundaries depend on discipline alone, and the cost of changing later grows with each phase.
2. **Mirror modules across the two packages** (routes per module in `apps/api`, logic and tables
   per module in `aiplc_core`). Less movement. Rejected: a feature still lives in two places,
   which is the problem being solved.
3. **One uv workspace package per module.** The strongest isolation. Rejected for now: many
   packages, shared migrations across packages and more build configuration for a solo developer,
   with no benefit over enforced boundaries inside one package. It remains the extraction path for
   a module that later becomes its own service.
4. **Microservices.** Rejected: network calls, separate deployments, distributed transactions and
   operations work far beyond what the product needs; a modular monolith keeps that path open.
5. **A modular monolith inside `aiplc_core`.** Each feature is a module that owns its API, schemas,
   logic, tables, jobs and email templates; a small kernel holds shared infrastructure; the apps
   only assemble; boundaries are enforced in CI.

## Decision

Option 5. The backend is a **modular monolith**: one codebase, one database, two process types
(API and worker), divided into modules with enforced boundaries.

### Layout

```text
packages/core/src/aiplc_core/
  kernel/                  shared infrastructure, no business rules
    config.py  logging.py  ids.py  crypto.py  errors.py  pagination.py  ratelimit.py
    uow.py  jobs.py  clock.py (utcnow)
    db/        Base, mixins, the shared metadata object, engine, session factory
    mail/      outbox, sender, renderer, the send-email job, email_deliveries table,
               shared layouts (_base.html, _button.html), template registry
    http/      ErrorResponse, responses_for, request metadata (client IP, user agent),
               generic dependencies (database session, unit of work, settings, kernel)
    app.py     Kernel: settings, engine, session factory, Redis, rate limiter, queue, secret box
  modules/
    __init__.py       the module registry: build_modules(kernel) builds every module in
                      dependency order and returns the Modules container; both apps use it
    audit/            the append-only audit log
    identity/         users, external identities, sessions, tokens, passwords, MFA, recovery codes
    organizations/    organisations, memberships, invitations, roles and authorisation, /me
    projects/         projects
    plants/           the plant catalogue and recorded traces (wraps aiplc_simulator)
    toolchain/        compile and toolchain information (wraps aiplc_plc)
    (B4 onward: runs/, agent/, usage/, exports/, deployments/, evaluation/, admin/)
  migrations/              Alembic: one history for the whole database; env.py imports every
                           module (each module's __init__ imports its models, registering its
                           tables on the shared metadata). Outside the kernel on purpose.
apps/api/src/aiplc_api/    composition root for HTTP: app factory, middleware (request ID,
                           origin check, no-store), error envelope and handlers, health and
                           readiness, OpenAPI export, development seed script
apps/worker/src/aiplc_worker/  composition root for jobs: builds the kernel and modules and
                               registers their jobs
```

### Inside a module

```text
modules/<name>/
  __init__.py   the PUBLIC interface: the only file other code may import
  module.py     build(kernel, <upstream modules>) -> <Name>Module (services, routers, jobs)
  api.py        FastAPI router(s): path operations only, no business logic
  schemas.py    Pydantic request and response models (the API contract)
  service.py    business logic (split into a services/ folder when it grows)
  models.py     the SQLAlchemy tables this module owns
  deps.py       FastAPI dependencies this module offers to others (for example CurrentUserDep)
  jobs.py       worker tasks and register(queue)
  errors.py     module-specific errors (mapped to codes in the kernel catalogue)
  hooks.py      protocols this module calls but does not implement (see rule 7)
  templates/    this module's email templates
  data/         this module's data files
```

A module only creates the files it needs. Naming: `models.py` is always the database tables,
`schemas.py` always the Pydantic API models.

### Rules

1. **A module is a vertical slice.** Everything a feature needs (routes, schemas, logic, tables,
   jobs, templates, data) lives in its module folder.
2. **One public interface per module: its `__init__.py`.** Other modules and the composition roots
   import only `aiplc_core.modules.<name>`, never its submodules. Everything else is private.
3. **Dependencies run one way, in this order** (a module may use modules listed before it):
   `audit` → `identity` → `organizations` → `projects`; `plants` and `toolchain` depend only on
   the kernel, `identity` (optional signed-in user) and their engine package. New modules are
   added to the order in the ADR that introduces them or in the phase's implementation notes.
   No cycles.
4. **The kernel holds no business rules and never imports a module.**
5. **Each table has exactly one owning module.** Only the owner's code reads or writes it; other
   modules call the owner's public services. Foreign keys across modules are allowed (one
   database: integrity matters more than purity) and every one is listed in the owning module's
   `models.py` docstring with its `ON DELETE` behaviour. Existing table names are kept; new
   tables are named so their owner is obvious.
6. **Work across modules in one transaction** passes the `UnitOfWork` to the other module's
   public service; no module writes another's tables.
7. **When a module must call a module that depends on it, it defines a protocol in `hooks.py`**
   and `build_modules` injects the implementation (dependency inversion). No event bus is
   introduced until hooks multiply; record that as a Candidate when it happens.
8. **Engines stay framework-free.** `aiplc_plc`, `aiplc_simulator`, `aiplc_ladder` and
   `aiplc_agent` import no FastAPI, SQLAlchemy or `aiplc_core`; the module that wraps an engine is
   the only product code that imports it.
9. **Composition roots only assemble.** `apps/api` and `apps/worker` build the kernel, call
   `build_modules(kernel)`, then mount routers (API) or register jobs (worker). Hooks are wired
   inside `build_modules`, so the two apps can never be assembled differently. No business logic.
   Each module's `__init__.py` imports its own `models.py`, so importing a module registers its
   tables.
10. **Enforced in CI with import-linter.** Contracts: the kernel cannot import modules; modules
    follow the dependency order (layers); each module's submodules are protected so only the
    module itself imports them; engines cannot import `aiplc_core`. `make check` and CI fail on a
    broken contract.
11. **Tests mirror the layout:** `packages/core/tests/kernel/`, `packages/core/tests/modules/<name>/`
    and `apps/api/tests/modules/<name>/` (HTTP behaviour through the assembled app).

### Breaking today's identity–organisations cycle

- **Registration** creates the personal organisation through a hook: `identity` defines
  `UserRegisteredHook` in `hooks.py`; `organizations` implements it; `build_modules` injects
  it. Same unit of work, so registration stays atomic.
- **The starting organisation of a new session** comes from an `ActiveOrganizationResolver` hook
  defined by `identity` and implemented by `organizations`.
- **Removing a member** calls `identity`'s public `clear_active_organization(...)` (allowed:
  `organizations` depends on `identity`).
- **`/v1/me`** moves to `organizations`, the first module that knows both the user and their
  memberships. Its path and response do not change.
- **Authorisation** (`membership_for`, `require`, `Action`, `Role`) becomes part of
  `organizations`' public interface; every tenant-scoped module calls it.
- **Audit event types** move to their modules (`identity` defines its `auth.*` types,
  `organizations` its `org.*` types); stored values do not change. The audit module accepts any
  type of the form `<area>.<event>`.

## Consequences

- **Easier:** a feature is found in one folder; a new phase adds a module instead of editing shared
  files; reviews and tests are scoped; a module with a clean public interface can later become a
  separate package (option 3) or service.
- **Harder:** a little more structure to follow (`module.py`, public `__init__.py`); calls between
  modules go through services instead of shared tables; cross-cutting changes touch several modules.
- **`aiplc_core` gains a FastAPI dependency** because modules own their routers. The worker image
  carries FastAPI as well; accepted.
- **The restructure itself changes no behaviour.** It is verified by an unchanged test suite (same
  tests, same assertions), a byte-identical `openapi.json`, an Alembic autogenerate with no
  changes, and pyright, ruff and import-linter all passing. See the "Modular backend restructure"
  section of the backend roadmap.
- **We would know this was wrong** if modules routinely need each other's internals (boundaries in
  the wrong places: redraw them) or if import-linter exceptions pile up (record each one with a
  reason; more than a handful means the design needs revisiting).
- **Follow-up:** each new backend phase from B4 states which module it creates or changes.

## Correction (2026-12-18)

When this ADR was accepted, rule 8 described the engines as already framework-free. They were not:
`aiplc_plc` and `aiplc_simulator` imported `aiplc_core.logging`, `aiplc_core.errors` (their errors
subclassed `AppError` to carry an error code and HTTP status) and `aiplc_core.config` (the
reference-suite runner and the `aiplc-sim` command read `Settings`), and all four engine packages
declared a dependency on `aiplc-core`. The decision is unchanged. The restructure makes the engines
framework-free in a commit of its own before the `plants` and `toolchain` modules are created:
engine errors get framework-free bases, the wrapping modules map them to the current error codes,
engines log through `structlog` directly, and the code that reads `AIPLC_*` settings moves to the
`plants` module. Contract 5 then applies as written, with no exceptions.
