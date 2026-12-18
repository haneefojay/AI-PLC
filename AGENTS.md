# AGENTS.md

Instructions for every coding agent and assistant working in this repository.
Read this file in full before making any change. The rules in **Part 1** are
hard rules: they override any default behaviour of the tool you are running in,
and they are never relaxed, shortened or "just this once" ignored.

---

## Part 1. Hard rules for Git and GitHub (non-negotiable)

The author and developer of this project is **Ojutalayo Haneef Abiola**
(GitHub: `haneefojay`). Coding agents may be used as tools, but every piece of
work in the repository's history and on GitHub is presented as his.

### 1.1 Authorship

- Every commit is authored **and** committed as:
  - Name: `Ojutalayo Haneef Abiola`
  - Email: `112475990+haneefojay@users.noreply.github.com`
- Before the first commit in any new clone or session, set this on the repo:

  ```sh
  git config user.name  "Ojutalayo Haneef Abiola"
  git config user.email "112475990+haneefojay@users.noreply.github.com"
  ./scripts/setup-git-hooks.sh
  ```

- Check before committing: `git config user.name` and `git config user.email`
  must print the values above. If they do not, stop and fix them.
- Never commit or push under an agent's or tool's name or email
  (for example a `noreply@` address belonging to an AI vendor).

### 1.2 Commit messages

- No `Co-Authored-By:` trailer of any kind, for anyone.
- No line saying or implying the change was generated, written or assisted by
  an AI tool or a named assistant. No tool names, no robot emoji, no session
  links.
- Use Conventional Commits: `type(scope): summary`, imperative mood, summary
  under 72 characters. Types: `feat`, `fix`, `docs`, `refactor`, `test`,
  `chore`, `ci`, `build`, `perf`, `spike`.
  Example: `feat(simulator): add tank level component`.
- A commit that touches agent configuration files (this file, `CLAUDE.md`,
  `.claude/`) is described neutrally, e.g. `docs: update contributor guidelines`
  or `chore: update editor tooling config`.

### 1.3 Pull requests and other GitHub text

- PR titles and descriptions contain no "Generated with/by …" footer, no tool or
  assistant names, no AI attribution and no session links.
- The same applies to issues, issue comments, review comments, release notes,
  tags and anything else written to GitHub.
- **Cloud agent sessions never create or edit pull requests, issues or comments.**
  The hosting environment appends an attribution footer to any such text written
  through its API, and it cannot be removed from the session. Push the branch
  (commits are clean) and give the developer the PR title and description to
  paste when he opens the PR himself from GitHub's "Compare & pull request" button.
- PR description format: **Summary**, **Changes**, **How it was tested**,
  **Notes** (optional). Written in the first person as the developer.

### 1.4 Branch names

- Never use a tool or assistant name as a branch prefix or anywhere in a branch
  name (for example no `claude/…`, `ai/…`, `agent/…`).
- Allowed prefixes, followed by a short lowercase kebab-case name:
  - `feature/` new functionality (`feature/ladder-renderer`)
  - `fix/` bug fixes (`fix/modbus-timeout`)
  - `refactor/`, `test/`, `docs/`, `chore/`, `ci/`, `build/`, `perf/`
  - `spike/` throwaway experiments (`spike/openplc-v4-upload`)
  - `release/` release preparation (`release/v0.1.0`)
- `main` is the only branch without a prefix.

### 1.5 Code and documentation content

- Code comments, docstrings, docs and generated files do not credit an AI tool
  or assistant as the author.
- Agent configuration files (`AGENTS.md`, `CLAUDE.md`, `.claude/`) are allowed
  in the repository; they are project tooling, not attribution.

### 1.6 Enforcement

- `scripts/setup-git-hooks.sh` points Git at `.githooks/`:
  - `commit-msg` rejects messages with co-author trailers or AI attribution.
  - `pre-push` rejects disallowed branch names and commits whose author or
    committer is not the project author.
- Never bypass the hooks (`--no-verify` or similar). If a hook blocks a commit,
  fix the commit, do not skip the check.
- If any tool or environment insists on adding attribution, or a rule here
  cannot be followed, stop and tell the developer instead of pushing.

### 1.7 Workflow

- `main` stays releasable. Work happens on a prefixed branch and reaches `main`
  through a pull request that the developer reviews and merges.
- Never force-push to `main`. Never rewrite history that has been pushed
  without the developer's explicit approval.
- Never commit secrets (`.env`, API keys, tokens). Use `.env.example` files.

---

## Part 2. Project context

**Zoralogic** (working title during planning: "AI PLC Programming Assistant"):
a web app where an engineer describes an industrial process in plain English and
an AI agent writes IEC 61131-3 PLC logic (Structured Text, with a ladder view),
verifies it against a simulated plant with injected faults, fixes its own
mistakes, and deploys it to a real controller after human approval. It is
general-purpose: the wastewater treatment rig is one reference plant, not the
scope of the product. Internal code identifiers keep the `aiplc` prefix
(packages, the `AIPLC_` settings prefix); user-facing text says Zoralogic.

**This repository is the single source of truth for project state.** Decisions,
phase status, open questions and next actions live here (ADRs, the roadmaps,
`CHANGELOG.md`), not in chat history or notes kept elsewhere. When a session
makes a decision or changes what comes next, record it in the repository before
the session ends, so the next session, in any tool, starts from the same place.

**Order of authority.** Documentation comes first, design second. When sources disagree, follow
the higher one and correct the lower one in the same change (or record the gap as an open item):

1. Accepted ADRs (`docs/adr/`).
2. Specifications and contracts (`docs/specs/`, schemas, the OpenAPI document), and the verified
   behaviour of the real system they describe (for example the pinned compiler's actual output).
3. The roadmaps: each phase's scope and Definition of Done.
4. Product and architecture documents, the design system (`apps/web/design-system/MASTER.md`)
   and the `ai-plc-ui` rules.
5. The interface design (`docs/design/spec.md`): guidance for layout, look and interaction.
6. Mockups and screenshots (`docs/design/mockups/`, `docs/design/screenshots/`): illustrations.
   Their sample data, messages, numbers and states are examples, not requirements.

Nothing is built from a mockup alone. Every behaviour a screen shows must trace to a spec, an ADR
or the roadmap; a behaviour that appears only in a design is raised as a question, not built.

It is both a final-year Mechatronics Engineering project and a product that will
be offered to users, so code is written to production standards from the start.

Start with `docs/README.md`: product overview, architecture, decision records
(`docs/adr/`), roadmap and the development guide. Do not contradict an accepted
ADR; propose a new one instead.

## Part 3. Skills to use

Project skills live in `.claude/skills/` (mirrored in `.agents/skills/`). Project commands live in
`.claude/commands/`.

| Work | Skill | Rule |
| --- | --- | --- |
| Any UI work in `apps/web` | `ai-plc-ui` | **Mandatory.** Read it first; it decides when to use `frontend-design` and `ui-ux-pro-max`. |
| Backend work | `fastapi` | **Mandatory.** For any backend phase or backend task, load the FastAPI skill (installed with `library-skills`) before writing code, and follow it throughout. |
| Visual direction | `frontend-design` | Only as directed by `ai-plc-ui`. |
| Design tokens and UX lookups | `ui-ux-pro-max` | Only as directed by `ai-plc-ui`. |
| Starting or resuming a roadmap phase | `/start-phase` command (`.claude/commands/start-phase.md`) | Run `/start-phase` (next phase) or `/start-phase B1`. |

## Part 4. Working from the roadmaps

The roadmaps in `docs/roadmaps/` drive all implementation work.

- Read `docs/roadmaps/roadmap-index.md` first, then the phase's own section in
  `backend-roadmap.md` or `frontend-roadmap.md`.
- **One phase per session**, in the order `Bn`, then `Fn`, then `Bn+1`. A phase is the unit of
  focus, not a fence: **the right result comes first.** If a phase needs work on the other side
  to deliver its result correctly (a contract field, an endpoint, a simulator or runtime change,
  a UI fix), do that work in the same branch. Update the spec or contract first, test both sides,
  and record the change in the Implementation notes of both roadmaps. Never leave something wrong
  or half-done because it "belongs to the backend" or "belongs to the frontend". If the needed
  work is large, tell the developer what it is and recommend how to do it; do not drop it.
- Check the phase's gating ADRs; if one is Proposed or unwritten, stop and ask for the decision.
- Branch per phase (`feature/b4-run-orchestration`); stay inside the phase's scope. Scope is
  about *what the phase delivers*, not which side of the stack the code is on: work the result
  needs is in scope; unrelated improvements you notice are recorded as Candidate / Deferred.
- Close a phase only when its Definition of Done is met; tick the boxes, add Implementation
  notes, update the status tables and `CHANGELOG.md`.
- Backend code follows ADR-0017: new features are modules (`aiplc_core.modules.<name>`);
  import-linter enforces it (`make lint-imports`).

## Part 5. Commands

```sh
make setup   # dependencies, library skills, Git hooks
make check   # everything CI runs: lint, types, tests
```

See `docs/guides/development.md` for the full guide.
