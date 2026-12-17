# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- The API exposes `Retry-After` to browser clients (CORS), so the editor can count down a compile
  limit.
- Phase B0 closed: the development-laptop `docker compose up` check is confirmed.
- Order of authority recorded in `AGENTS.md`: ADRs, specs and roadmaps come before the interface
  design; mockups are illustrations, and nothing is built from a mockup alone.
- ADR-0004 accepted (plants are Modbus slaves polled by the runtime); ADR-0003 validated.
- Product named Zoralogic: README, docs, web app title and API title updated; internal `aiplc`
  identifiers unchanged.
- Project state (decisions, open questions, next actions) is kept in the repository only;
  `AGENTS.md` and the roadmap index say so.

### Added

- Structured Text playground at `/playground` (phase F1): read-only examples, a scratch file kept
  in the browser, compile on demand (Ctrl/⌘ B, F7) or when typing pauses, with the real
  compiler's diagnostics shown on their lines and in a problems list; "Changes vs example" diff,
  Compiler tab, status bar and keyboard shortcuts sheet.
- Reusable `StEditor` (Monaco, self-hosted; Structured Text grammar, token-based themes, edit,
  read-only and diff modes), `ProblemsList` and `StatusBar` components for the project workspace.
- Playwright tests for every compile state from recorded API responses, and a live suite against
  the real compiler that CI runs in the Docker integration job.
- Interface design for the project workspace (F4–F5) and the F1 Structured Text editor and
  playground, approved 17 Dec: specification, self-contained HTML mockups in both themes and
  screenshots (`docs/design/`).
- Design tokens for code: a quiet syntax palette (`syn-type`, `syn-literal`) and diff line tints
  (`diff-add`, `diff-del`), covered by the contrast test.
- Monorepo foundation: Python workspace (API, worker, core and domain packages) managed with
  uv, Next.js web app managed with pnpm.
- `/health` endpoint, typed settings and structured logging.
- API conventions (`docs/specs/api-conventions.md`): canonical error envelope on every error path,
  `X-Request-ID` on every response, 1 MB body limit, committed OpenAPI document with a CI drift
  check (`make openapi`).
- Local services (Postgres, Redis) via Docker Compose.
- CI for linting, type checking, tests, build and repository rules; Dependabot.
- Documentation: product overview, architecture overview, architecture decision records,
  development guide, and paired roadmaps (index, backend phases `B0`–`B12`, frontend phases
  `F0`–`F12`).
- Zoralogic design system (`apps/web/design-system/MASTER.md`): light and dark tokens with an AA
  contrast test, self-hosted Atkinson Hyperlegible fonts and a lint rule against raw colours.
- Web UI foundation: restyled shadcn/ui primitives, domain primitives (tag chip, status and
  verification badges, draft label, empty, error and connection states), application shell with
  live API status and theme switching, and a development-only component workbench.
- Typed API client: `@aiplc/ts-contracts` generated from the OpenAPI document with a CI drift
  check, `ApiError` parsed from the error envelope, `X-Request-ID` on every request and TanStack
  Query retry defaults.
- Playwright smoke test and an end-to-end CI job.
- PLC toolchain (B1): pinned STruC++ 1.0.0 compile sandbox image (`infra/images/strucpp`) and
  OpenPLC Runtime v4.4.1 under the compose profile `plc`, with a local TLS certificate.
- `packages/plc`: `CompilerService` (one locked-down container per compile; structured
  diagnostics; ST unit-test runner), `ProgramPackager` (the runtime's upload ZIP with Modbus
  master configuration) and `OpenPlcV4Adapter` (admin bootstrap, JWT, upload, build, start,
  stop, status, logs).
- `packages/simulator`: Modbus TCP slave (FC 1–6, 15, 16) and a motor test plant.
- `toolchain.v1` API: `POST /v1/toolchain/compile` and `GET /v1/toolchain/info`, size-limited
  and rate-limited; new `timeout` error code (504).
- Docker integration suite (`make integration`) and a CI `integration` job: real compiles, the
  sandbox's lockdown and a motor start, E-stop and fault run on Runtime v4.
- Third-party component and licence register (`docs/architecture/third-party.md`) and the B1
  spike report (`docs/spikes/b1-openplc-v4.md`).

### Fixed

- `.env.example` now loads as written: `AIPLC_API_CORS_ORIGINS` is a JSON list, and blank
  secrets mean "unset".
