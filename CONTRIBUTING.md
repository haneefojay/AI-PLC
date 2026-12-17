# Contributing

This project is developed and maintained by Ojutalayo Haneef Abiola. This guide describes
how changes are made, reviewed and merged.

## Workflow

1. Open or pick an issue. Each roadmap phase is an issue labelled with its phase ID (`B4`, `F4`);
   one branch and one pull request per phase (see `docs/roadmaps/roadmap-index.md`).
2. Create a branch from `main` with an allowed prefix and a kebab-case name:
   `feature/`, `fix/`, `refactor/`, `test/`, `docs/`, `chore/`, `ci/`, `build/`, `perf/`,
   `spike/`, `release/`. Example: `feature/tank-level-component`.
3. Commit in small, focused steps (see below).
4. Run `make check` before pushing.
5. Open a pull request using the template. CI must pass before merge.
6. Merge with **Squash and merge** so `main` reads as one commit per change.

`main` is always releasable. Never force-push to `main` or rewrite pushed history.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`

- Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`, `spike`,
  `revert`.
- Scopes follow the package or app: `web`, `api`, `worker`, `core`, `agent`, `ladder`,
  `simulator`, `plc`, `plants`, `benchmark`, `firmware`, `hardware`, `docs`.
- Summary in the imperative mood, under 72 characters: `fix(simulator): clamp tank level`.
- No co-author trailers. All commits are authored by the project author.

The Git hooks in `.githooks/` enforce these rules locally (enable them with
`./scripts/setup-git-hooks.sh`), and CI checks them again on every pull request.

## Code standards

| Area | Standard | Tooling |
| --- | --- | --- |
| Python | Ruff rules and formatting, strict type checking | `ruff`, `pyright` |
| TypeScript | Next.js ESLint config, strict TypeScript | `eslint`, `tsc`, `prettier` |
| Tests | Every behaviour change has a test; bugs get a regression test | `pytest`, `vitest` |
| Specs | Schemas and contracts are written before the code that depends on them | `docs/specs/`, `schemas/` |
| Decisions | Significant technical decisions are recorded as ADRs | `docs/adr/` |

### Safety-relevant code

Changes to safety rules, assertions, the verification loop or the deploy path need:

- tests that show unsafe programs are still rejected (known-bad "golden" programs), and
- a note in the pull request's "Safety and verification impact" section.

## Documentation

- User-facing or architectural changes update `docs/` in the same pull request.
- Notable changes are added to `CHANGELOG.md` under **Unreleased**.
- New decisions get an ADR (copy `docs/adr/0000-template.md`).
