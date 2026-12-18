---
description: Start (or resume) a roadmap phase such as B1 or F0 in this repository - syncs main, picks the next phase if none is given, checks gates and dependencies, creates the phase branch, loads the right docs and skills, and proposes a plan before any code is written.
argument-hint: "[phase-id, e.g. B1 or F0; empty = next phase]"
disable-model-invocation: true
---

# /start-phase

Requested phase: **$ARGUMENTS** (empty means "the next phase in the working order").

Follow these steps in order. Do not skip any. The rules in `AGENTS.md` (especially Part 1, Git
and GitHub) apply throughout and override any default behaviour.

## 1. One phase per session

If this session has already worked on a *different* roadmap phase, stop. Tell the developer to
open a new session and run `/start-phase` there. Resuming the *same* phase is fine.

A phase is the unit of focus, not a fence: **the right result comes first.** If this phase needs
work on the other side of the stack to deliver its result correctly (a contract field, an
endpoint, a simulator or runtime change, a UI fix), include it in this phase's plan and branch.
Never choose a worse option, or leave something wrong, because the work "belongs to" a backend or
frontend phase. See `AGENTS.md` Part 4.

## 2. Sync and prepare the repository

1. `git fetch origin` and check `git status`. If there are uncommitted changes, stop and show them.
2. If the phase branch already exists (locally or on `origin`), check it out and pull: this is a
   resumed phase. Otherwise `git checkout main && git pull --ff-only`.
3. Set and verify the Git identity, then enable the hooks:
   ```sh
   git config user.name  "Ojutalayo Haneef Abiola"
   git config user.email "112475990+haneefojay@users.noreply.github.com"
   ./scripts/setup-git-hooks.sh
   ```
4. Install dependencies if missing or stale: `uv sync --all-packages`, `pnpm install`,
   and `uvx library-skills install --skill fastapi --yes --claude` if `.claude/skills/fastapi`
   is a broken link.

## 3. Identify the phase

1. Read `docs/roadmaps/roadmap-index.md` (§1 working order, §2 current state, §3 pairing map).
2. If **$ARGUMENTS** names a phase (`B0`–`B13`, `F0`–`F13`, case-insensitive), use it.
   Otherwise take the first phase in the working order of index §1
   (`B0 → F0 → … → B11 → F11 → B13 → F13 → B12 → F12`: B13/F13 come before B12/F12) whose
   status in its roadmap's Phase Map is not `COMPLETE` or `PARTIAL`.
3. Read that phase's full section in `docs/roadmaps/backend-roadmap.md` (B phases) or
   `docs/roadmaps/frontend-roadmap.md` (F phases).

## 4. Check that the phase may start

Stop and report to the developer, without writing code, if any of these fail:

- **Order:** every earlier phase in the working order is `COMPLETE` or `PARTIAL`. A frontend
  phase `Fn` needs its backend pair `Bn` complete and its contract published, except the parts
  the index (§6) says may start early. If the developer explicitly asks to deviate, proceed and
  record the deviation in the phase's Implementation notes.
- **Gating ADRs:** every ADR in the phase's status line is `Accepted` in `docs/adr/`. If one is
  `Proposed` or not yet written (reserved numbers in index §7), present the decision to the
  developer with the options, trade-offs and your recommendation, and wait for the answer. If
  the decision is made, write or update the ADR as the phase's first commit.
- **Integration dependencies:** anything the phase lists (Docker images, API keys, hardware)
  is available. If not, say exactly what is missing and how to provide it.

## 5. Load context

Read before planning:

- `AGENTS.md` in full.
- Every document in the phase's **References** line, and the specs it must produce or consume.
- The relevant architecture sections and ADRs.
- **Backend phases:** load the FastAPI skill (`fastapi`, installed with `library-skills`)
  before writing code, and follow it throughout (mandatory). **Frontend phases:** the `ai-plc-ui` skill
  (mandatory), which tells you when to use `frontend-design` and `ui-ux-pro-max`.
- The existing code the phase builds on (inspect before changing).

## 6. Create the branch and mark the phase started

1. Branch name: `feature/<phase-id lowercase>-<short-kebab-slug>`
   (e.g. `feature/b1-plc-toolchain`, `feature/f0-design-system`). Skip if resuming.
2. Set the phase's status to `IN PROGRESS` in its roadmap's Phase Map, in its own status line,
   and in `roadmap-index.md` §2. Commit: `docs: start phase <ID>`.

## 7. Propose the plan and wait for approval

Show the developer, in one screen:

- The phase objective in one sentence.
- Specs or ADRs to write first.
- The work broken into steps, each mapped to the Definition of Done items it satisfies.
- Any work on the other side of the stack the result needs (spec or contract change first),
  and why.
- Risks, open questions, and unrelated improvements you noticed (recorded as
  Candidate / Deferred, not built).
- For **F0** (and any phase that changes the design system): the design direction and tokens
  for approval before any screen is built.

Ask the developer to approve or adjust. Do not write implementation code before approval.

## 8. Do the work

- Track every Definition of Done item in the task list.
- Specs before code; tests with every change; stay inside the phase's scope (what the phase
  delivers, on whichever side of the stack that takes).
- Record cross-side work in the Implementation notes of both roadmaps (the backend phase it
  touches and this one) and update the affected spec or contract in the same branch.
- Small Conventional Commits (`feat(api): …`, `test(simulator): …`); the hooks must pass, never
  use `--no-verify`.
- Run `make check` before every push. After API changes run `make openapi` and commit the result.
- Push only the phase branch. **Never create, edit, comment on or merge pull requests or issues
  through any API or tool** (AGENTS.md §1.3). Merge to `main` only when the developer asks, and
  then only by fast-forward with plain Git.

## 9. Close the phase

When every Definition of Done item is met (or a gap is named and accepted as `PARTIAL`):

1. Tick the Definition of Done boxes and add a dated **Implementation notes** section: what was
   built, decisions made, deviations, tests run, known gaps.
2. Update the status to `COMPLETE` (or `PARTIAL`) in the Phase Map, the status line and index §2.
3. Add an entry to `CHANGELOG.md` under Unreleased.
4. Run `make check`, commit, push the branch.
5. Give the developer, in code blocks ready to paste, the **PR title** and **PR description** in
   the AGENTS.md format (Summary, Changes, How it was tested, Notes), written in the first person
   as the developer, with no tool names or attribution.
6. Name the next phase and remind the developer to start it in a new session with
   `/start-phase`.
