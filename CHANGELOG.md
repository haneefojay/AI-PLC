# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- Product named Zoralogic: README, docs, web app title and API title updated; internal `aiplc`
  identifiers unchanged.
- Project state (decisions, open questions, next actions) is kept in the repository only;
  `AGENTS.md` and the roadmap index say so.

### Added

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
