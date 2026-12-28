# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- Keyboard users can scroll the run stages. Organisation, stage and ladder controls now
  include their visible labels in their accessible names. Account links are underlined.

- Workers reclaim abandoned messages even on idle Redis streams. Compiler timeouts
  also remove containers that were created but never started.

- A run cancelled during final evaluation now ends as cancelled even when the worker had
  already made its last cancellation check.

- The benchmark page distinguishes difficulty from verification method and describes the limits
  of a held-out scenario for any task count.

- Two installations on one machine, such as the tests beside a real run, no longer remove each other's sandbox containers.
- A free call of the scripted model no longer stores the global AI spending limit. It could fix the limit at zero, and
  a later change in `.env` had no effect. Migration `0011` removes such a zero.
- Opening a finished run with a long history no longer freezes the page. The workspace drew itself once per stored event.
- The trace's list of signals can be scrolled with the keyboard.
- A program that compiles but cannot run on the PLC (no `CONFIGURATION Config0`, or a named constant as a `CASE`
  label) ended "Something went wrong" as if the product had failed. It now ends "Did not compile" and says why.
- An AI provider that answers with an error status is no longer counted against the budget.
- An unknown component in a plant definition is refused. It was skipped before, which would have frozen its signals.
- Email and verification workers resume Redis stream reads after transient timeouts and
  connection failures. Cancelling run maintenance no longer leaves unawaited coroutines.
- Windows developers can start the web app, API, workers and PLC toolchain with `.\dev.bat`.
  The launcher supports both asynchronous PostgreSQL connections and Docker subprocesses.
- Running or saving a program that was not changed keeps its own version. An older ladder program could
  have been saved again as Structured Text and lost its ladder.
- An archived project that opens on its spec says it is read-only and how to edit it again, as it does
  on its program.
- The first run after a run worker starts on a fresh machine could end "Something went wrong on our
  side", because the first compile is slow and passed the 10 s compile limit. The worker now compiles
  a small program before it takes a run, and a compile that does time out says so.

- Real AI providers: current Anthropic models refuse a forced tool call, and 6,000 output tokens and 60 s
  were too little for models that think first. The agent no longer forces the call and the limits are
  settings. Not yet tried with a live provider.
- An I/O tag that is a reserved word of the PLC language is refused in the spec, at its row, instead of
  failing later in every generated program.

### Added

- Local terms and privacy review, version checks for product and staff access, personal ZIP
  export, acceptance history and seven-day deletion requests in Settings. Administrators
  can schedule deletion from user detail. Launch requires new, approved policy versions.
- Projects has a skippable, replayable Describe, Verify and Report tour with no AI calls.
- Production route budgets, accessibility and browser checks, deferred chart loading
  and optional browser error reporting with a restricted payload. Hosted beta stays closed.

- Personal ZIP export, versioned policy acceptance and account deletion with seven
  days to cancel by email. Administrators can request deletion with a reason.
- Local backup verification, Prometheus and Grafana monitoring, optional error reporting,
  worker load profiles and CI security checks. See the [B12 review](docs/evaluation/b12-local.md).

- Staff can open the Admin console from the account menu to review platform health,
  usage and audit history, manage accounts and invitations, and pause AI calls or new runs.
  The console shows separate read and write verification timers and records a reason for
  each action. Customer project content stays out of staff views.
- Platform administration API and server CLI with audited staff permissions, service health,
  suspension, session revocation, usage limits, spending and run controls. Platform staff cannot
  operate the rig.
- Invitation-only beta registration with single-use email links and normal address verification.
  Customers who lose their authenticator and recovery codes can confirm a staff-initiated reset
  by email and password and have 24 hours to cancel.

- The signed-in benchmark dashboard shows how the held-out pass rate changes from the first
  ladder answer to the repaired program. Compare published models on shared repeats, inspect
  failures and effort per task, and download SVG figures and CSV data. The page stays empty
  until a real result is published. Verification against both providers is still open.

- The [benchmark](benchmark/README.md) now covers 24 tasks across three verification methods.
  The original ten remain available as v1. Paired model sweeps share a spending limit and resume
  from stored answers. Reports include held-out and visible results, confidence intervals,
  failures and cost distributions. Signed-in readers can compare published summaries.
  Paid runs, publication and default model selection remain deferred.

- Choose **Compose a plant** for level 2 verification. Confirming the specification opens
  a proposal for review. Inspect the connections, checks and locked safety rules, adjust
  parameters within their limits, then choose **Confirm and verify** to run against that
  exact plant. **No plant** still starts level 1 when the specification is confirmed.

- B10 adds the composed plant API, bounded conveyor, heater and counter components,
  and human confirmation before level 2 simulation. Reports identify the confirmed
  model and explain the risk of a shared misunderstanding.

- Phase F9 (partial) adds Targets and Deployments. Members can request deployment from a verified
  run, inspect the audit trail and stop the rig from any device. On-site approval requires an
  owner or administrator to confirm the exact version with recent MFA. The browser flow passed
  on a simulated site. Physical acceptance awaits the wastewater rig.
- Phase B9 (partial): verified programs can be deployed to a rig ([`deploy.v1`](docs/specs/deploy-protocol.md)).
  The rig itself is not built.
  - **Deployment.** A member requests, and an owner or administrator approves on the rig's own computer with a sign-in code.
    Only a program that passed on the rig's plant, unchanged, can be deployed. Anyone in the organisation can stop, without
    a code. Every step is audited.
  - **Fail-safe board.** The Arduino Mega firmware switches every output off when it starts, resets, or hears nothing for
    half a second. Nothing moves again before START. `aiplc-sim board` runs the same logic without hardware.
  - **Real process times.** Process times have names, in the ladder view too. The plant `wastewater-rig` runs the rig's
    11-minute cycle in real time, in a queue of its own, once the same logic has passed the short plant.
  - **New settings, services and image.** `AIPLC_SITE_*`, `compose.rig.yaml`, `make site-worker`, `make site-web`, migrations `0012` to
    `0014`, and the sandbox image `0.7.0` (`make sandbox-image`).
  - **Open:** the serial test with a real Mega, the circuit's pin numbers, and the bench checklist.
- Phase F8: export and print in the web app ([interface design §17](docs/design/spec.md)).
  - **Export** on a version, a run, a report and in the editor's menu. A dialog shows the verification status first, then
    saves the program as Structured Text or PLCopen XML. A format that is not available says why.
  - **Print.** Every page of a printed ladder has the draft label and its page number. In a printed report a scenario stays
    on one page, and the Structured Text starts on a new one.
  - **Landing page.** Export is no longer "Coming soon". CODESYS import still is, until its import test has passed.
- Phase B8 (partial): a program leaves the product as Structured Text or PLCopen XML ([`export.v1`](docs/specs/export.md)).
  - **Files.** Each one starts with the verification result, plant, versions and draft label. A failed or unverified program says so first.
  - **PLCopen XML** holds the logic as Structured Text without I/O addresses, with a table of every point to link. It is
    compared with the saved program before it is sent.
  - **API.** `GET /v1/programs/{id}/export` downloads a file; `GET /v1/programs/{id}/exports` says what is available and why.
  - **Checks.** CI validates the XML against the official TC6 schema (`make tc6-schema`).
  - **Open:** the import test in CODESYS ([checklist](docs/evaluation/codesys-import.md)).
- Phase F7 (partial): reports, the benchmark page and the demonstration ([interface design §16](docs/design/spec.md)).
  - **Report.** `/reports/[run]` shows a run's verdict, checks, trace, ladder, Structured Text and provenance to members
    of its organisation, and prints cleanly from the browser with the draft label.
  - **Benchmark.** `/benchmark` shows published results with their counts, and says so when there are none yet.
  - **Scripted model.** Runs, reports, printouts and program versions say when stored answers stood in for an AI model
    (`scripted`, migration `0010`).
  - **Plant drawing.** The wastewater filter column is drawn as "not simulated", **Enlarge** opens the drawing at window
    size, and the catalogue shows where scenarios start. Needs the sandbox image `0.6.0` (`make sandbox-image`).
  - **Demonstration.** `make seed` adds a wastewater project, and the [guide](docs/guides/demo.md) holds the script.
  - **Open:** the rehearsal on the presentation laptop and the backup video.
- Phase B7 (partial): the wastewater plant and the benchmark.
  - **Wastewater plant** (`plants/wastewater-sbr/`): feed, aerate, settle, decant and desludge, by hand or
    automatically, with the rig's I/O map and every control rule of the design draft as a check. Ten scenarios with
    seven faults, a golden program in Structured Text and ladder, 19 programs that must fail, and a draft
    hardware profile with its pins still blank. The rig's I/O table is generated from the plant
    ([`hardware/wastewater-rig`](hardware/wastewater-rig/README.md)).
  - **Simulator.** Settling tanks, air pumps and turbidity probes, transfers between tanks, normally closed
    operator inputs, and starting conditions per scenario. Needs the sandbox image `0.5.0` (`make sandbox-image`).
  - **Benchmark** ([`benchmark.v1`](docs/specs/benchmark.md)): ten tasks on three plants, each with a scenario the
    model never sees; `aiplc-benchmark` runs the agent and a plain Structured Text baseline under a spending limit,
    can be resumed, and exports JSON and CSV. `GET /v1/benchmark/summaries` shows published results (migrations
    `0008` and `0009`).
  - **Agent.** Prompt v3 covers normally closed inputs. A run keeps the settings it was created with, logs every
    answer, and reports its best attempt when a later answer cannot be used. `AIPLC_AI_BASELINE` is gone.
  - **Web.** Symbols for the new components, normally closed inputs in the spec editor, and a scenario's starting
    conditions in the plant view and the report.
  - **Open:** the paid benchmark run. No result has been measured or published yet.
- Phase F6: the ladder view ([interface design §15](docs/design/spec.md)).
  - **Diagram.** Ladder programs open as an IEC 61131-3 ladder, with the selected rung's Structured Text
    under it, arrow keys, zoom and an A4 landscape print.
  - **Power flow.** Live and in playback, from what the PLC held during the run. A value that was not recorded
    says so and is never drawn as off.
  - **Light editing.** Change a contact, a preset or a comment, see the changed Structured Text, and save it as a
    new version that must be verified again.
  - **Internal values.** Ladder runs record timers, counters and step bits, for display only
    ([internal-values.v1](docs/specs/internal-values.md), ADR-0019): `GET /v1/runs/{id}/internal-values`, event
    `internal_sample`, migration `0007`. Needs the sandbox image `0.4.0` (`make sandbox-image`).
- Phase B6 (partial): programs as ladder models ([ladder.v1](docs/specs/ladder-model.md)).
  - **Compiler.** A ladder model is checked and compiled to readable Structured Text by our own
    deterministic compiler, with a map from each rung to its lines. ST blocks are for scaling and maths
    only and cannot drive an actuator.
  - **API.** `POST /v1/ladder/validate`, `POST /v1/ladder/compile`, `GET /v1/programs/{id}/ladder`, and
    `source_kind` on program versions; `ladder` programs can be saved (migration `0006`).
  - **Agent.** The agent writes ladders instead of ST. An invalid ladder is asked again with its problems.
  - Reference ladders for the motor, the tank and a four-step batch mixer, also in `make seed`.
  - **Open:** the paid check with a real model. Deferred; it does not block B7.

### Changed

- Turning off two-factor sign-in and making new recovery codes now ask for a code. A password alone is no longer enough.
- The wastewater plant has a new version: the check of the minimum settling time (A13) blamed a correct
  program when START was pressed right after the air pump had stopped. Programs
  verified on the old version must pass again before they can go to the rig.
- Phase F5: describe a process, confirm its spec and follow the agent
  ([interface design §14](docs/design/spec.md)).
  - **Agent pane.** The right pane holds the conversation, the open questions and the rounds; run
    history is behind a button. An interrupted reply changes nothing and can be sent again.
  - **Spec.** The draft's I/O, sequence, interlocks and checks are edited in place, with each problem
    at its cell. Confirming locks a version and starts the agent. A plant chosen first pins its I/O.
  - **Rounds.** Each round shows its program, compile result, failing checks and changes. The round
    cap, a spent AI budget and paused AI are told apart, and none reads as a pass.
  - **Level 1.** Runs without a plant show their checks and traces too.
  - The AI budget is in the Agent pane and in Settings → Usage. A project without a program opens on
    its spec.
- New landing page at `/`, replacing the placeholder: a short hero ("PLC code, verified before
  it runs.") with an illustrated, looping walkthrough of a verification run, a comparison with
  code from a chat tool, five steps, what you get, the tools it works with, an FAQ that carries
  the safety position, and a closing call to action. Get started goes to `/sign-up`, the plants
  link to `/plants`, and signed-in users still go to `/projects`
  ([design spec §12.2](docs/design/spec.md), [MASTER.md §12](apps/web/design-system/MASTER.md)).
  The product mark moved to `components/brand/zoralogic-mark.tsx` so the header and the landing
  page share it. Features that are not available yet (export and deployment) are labelled "Coming
  soon". The header fits one row on
  phones and the hero buttons line up with the text when they wrap.
- The FastAPI skill is mandatory for all backend work (`AGENTS.md` Part 3, `/start-phase`, backend
  roadmap rule 6). A session start hook installs it when the link is broken, so cloud and local
  sessions both have it, and `make check` and CI fail when it is missing
  (`scripts/check-fastapi-skill.sh`).
- Phase F4 closed: the run workspace. A project opens as a workspace where an engineer writes or
  pastes Structured Text, verifies it against a reference plant with injected faults, watches the run
  live and reads its report ([interface design §13](docs/design/spec.md)).
  - **Workspace.** Programs, plant I/O and assertions on the left; the editor over the evidence dock
    (assertions, trace and plant, problems, run log) in the centre; runs on the right. Panes resize
    by keyboard. Phones get read-only run status and reports. Rename and archive moved to the
    breadcrumb menu, replacing the project overview page.
  - **Runs.** Run saves unsaved edits as a version first; Stop takes its place while running. Live
    progress survives a lost connection, and a finished run shows only stored results.
  - **Report.** Outcome, every assertion with its failing window and "Show in trace", safety rules,
    provenance and the draft label. A rule that never came up says "Not triggered", not passed.
  - **Drafts.** Private server drafts with revisions, Autosave (on by default), and a recovery copy
    in the browser. A draft changed in another tab is never overwritten without a choice.
  - **Usage** in the header and Settings.
  - **Fixed:** leaving a page with the editor and coming back crashed it, in the playground too.
  - **Fixed:** buttons, badges, table headers and tabs use the text sizes of the design system on
    every screen; the header no longer makes React redraw the page when it loads.
  - **Tests and CI.** New job `runs-browser` drives real runs from a browser.
- Phase B4 closed: verification runs of hand-written Structured Text, queued, sandboxed,
  streamed live and stored with provenance ([ADR-0016](docs/adr/0016-run-sandbox-and-trace-storage.md),
  [`runs.v1`](docs/specs/runs.md), [`run-events.v1`](docs/specs/run-events.md)).
  - **Programs and runs.** Save immutable, content-hashed program versions; start a run against a
    reference plant (`POST /v1/runs`, `202`, `Idempotency-Key`); follow its status, history,
    report and trace; cancel it. Every scenario and fault case of the plant is verified, and only
    stored evaluator results can produce `passed`. Cancel, time limit, a lost or stopped worker,
    a sandbox failure or a trace that does not re-judge the same end the run `cancelled`,
    `timed_out` or `error`. Database triggers keep finished runs, results and traces unchanged.
  - **Sandbox.** Each run gets its own pair of containers with no network but loopback: the
    simulator driver and the pinned OpenPLC runtime, both non-root, read-only, without
    capabilities and with memory, CPU and PID limits, torn down when the run ends and reaped if a
    worker dies. New image `aiplc/sandbox` (`make sandbox-image`).
  - **Run worker.** `python -m aiplc_worker runs` (`make worker` now starts both workers) on its
    own stream, one run at a time, with heartbeats and maintenance every minute.
  - **Live events** over `WS /v1/runs/{id}/events` with replay from `after_seq`; the final live
    view equals the stored report.
  - **Reports** carry every assertion with its failing windows, the fixed safety rules, the
    scenarios and faults, provenance (program hash, plant version, seed, compiler, runtime and
    sandbox images, worker version, trace hashes) and "Draft — requires engineer review".
  - **Quotas** in the new `usage` module: one concurrent run and 50 runs a day per user by
    default, overridable per user or organisation; `GET /v1/me/usage`.
  - **Seed.** `make seed` adds a "Motor start/stop" project and queues a golden and a known-bad
    run, which the run worker executes (one passes, one fails).
  - **Tests and CI.** Every golden passes and every known-bad fails on the real pair; isolation is
    checked from inside the containers; cancel, time limit, a killed worker, duplicate messages,
    five queued runs and an email sent during a run are tested with real processes. New CI job
    `runs-integration` (`make integration-runs`).
- ADR-0018 accepted: a platform administration console for the Zoralogic team, separate from
  organisation admins. Staff roles (`support`, `administrator`) are granted only from the server's
  command line; the console needs TOTP, a fresh code for every change and a written reason; staff
  see metadata across organisations but never customers' programs, specifications or traces; every
  staff view and action is audited.
  - **New phase pair B13/F13** (Platform Administration), worked before B12/F12 so the beta's
    security review and runbook cover it. The admin endpoints and screen planned in B12/F12 moved
    there, with suspension, session control, a support-led MFA reset, limits, spending and run
    switches, the beta gate and the audit view. This gives B3's deferred ASVS 5.0 items 6.4.4,
    7.4.2 (disabling) and 7.4.5 an owner.
  - **`usage` module from B4:** limits, counters and spend move out of `runs` and
    `agent` into one module, so staff can change limits and budgets without a deploy.
  - **Cut list:** B13/F13 go only with the hosted beta; while the beta is in scope its minimum is
    never cut.
- Phase F3 closed: authentication and the projects workspace. The web app has its own sign-in
  (with the two-step code or a recovery code), sign-up, email verification, password reset and
  invitation pages; protected routes go to sign-in and come back; a step-up dialog confirms
  sensitive actions; the header has an organisation switcher and an account menu with Sign out.
  `/projects` lists, filters, creates, renames, archives and restores projects; another
  organisation's project shows a not-found screen. `/settings` covers the display name, password,
  two-step verification with recovery codes and active sessions; `/settings/organization` covers
  members, roles and invitations.
  - **Sign-out** clears cached data, playground drafts and a pending invitation in every tab, and
    also runs when a session expires; preferences stay.
  - **Security headers.** Pages send a content security policy, `nosniff` and a referrer policy;
    the API sends `nosniff` and a policy that forbids running or framing its responses, because
    the web app's headers do not reach proxied `/api` responses.
  - **The playground needs a session.** The temporary `AIPLC_TOOLCHAIN_ALLOW_ANONYMOUS` flag is
    removed.
  - **Tests.** A Playwright auth fixture, and live tests of sign-up through Mailpit, projects and
    tenancy, invitations and two-step verification in the CI integration job.
- The backend is restructured as a modular monolith (ADR-0017), with no change in behaviour: the
  OpenAPI document, the database schema, job names and settings are unchanged.
  - **Kernel and modules.** Shared infrastructure lives in `aiplc_core.kernel`. Each feature is
    a module under `aiplc_core.modules` (`audit`, `identity`, `organizations`, `projects`,
    `plants`, `toolchain`) and owns its routes, schemas, services, tables and email templates
    behind a public `__init__`.
  - **Thin apps.** The API and the worker only assemble the kernel and the modules.
  - **Hooks.** Identity reaches organisations through hooks wired at build time, so the old
    import cycle between them is gone.
  - **Engines.** `aiplc_plc`, `aiplc_simulator`, `aiplc_ladder` and `aiplc_agent` no longer depend
    on `aiplc-core`. They raise their own errors, which the toolchain and plants modules map to
    the same API errors as before. The `aiplc-sim` entry point now lives in the plants module,
    with the same command name and behaviour.
  - **Enforcement.** import-linter checks five contracts in `make check` and CI: the kernel stays
    below the modules, modules depend only downwards, projects, plants and toolchain stay
    independent, module internals are private, and the engines stay framework-free.
  - **Tests.** Tests mirror the new layout.
- ADR-0017 accepted: the backend becomes a modular monolith (a kernel for shared infrastructure,
  one module per feature owning its routes, schemas, logic, tables, jobs and templates, boundaries
  enforced by import-linter). The restructure is planned in the backend roadmap and must finish
  before B4.
- Phase B3 closed: accounts, organisations and projects. The API runs its own authentication
  service (ADR-0013): registration with email verification, Argon2id passwords against a
  common-password list, opaque cookie sessions (idle 24 h, absolute 14 days), password reset and
  change, optional TOTP with recovery codes, step-up within 10 minutes, Origin checks, progressive
  rate limits in Redis and an append-only audit log. Organisations with roles and invitations,
  and projects with archive and restore. The ASVS 5.0 checklist is in the B3 implementation
  notes; MFA stays optional as a documented deviation.
- The web app reaches the API through a same-origin `/api` rewrite; `AIPLC_API_ORIGIN` replaces
  `NEXT_PUBLIC_API_URL`.
- `toolchain.v1` needs a session and limits compiles per user. The temporary
  `AIPLC_TOOLCHAIN_ALLOW_ANONYMOUS` flag (refused in production) keeps the playground working
  until F3.
- Every API response carries `Cache-Control: no-store`.

- Phase F2 closed: plant catalogue, plant view and trace viewer. The trace axis shows seconds of
  trace time; plant time is a backend Candidate (faster-than-real-time simulation), and the
  conveyor symbol waits for a schema symbol.
- `trace.v1` signals may name an `actual_signal`: the true state behind a stuck sensor, written
  by the simulator (0.3.0) so the viewer can draw what the input should have read. Additive;
  the seven reference traces were regenerated on the real compiler and runtime.
- CI's Docker integration job also runs the plants live test against the real API.
- Working rule: a phase is the unit of focus, not a fence. When a phase needs backend or frontend
  work on the other side to get the right result, it does that work in its own branch and records
  it in both roadmaps (`AGENTS.md` Part 4, `/start-phase`, roadmap index §1).
- Phase B2 closed: simulation engine and reference plants. The E-stop rule is checked against a
  computed budget (150 ms with today's timings) instead of the literal "within one scan", and
  the safety rules cover actuators only; both recorded in `docs/specs/safety-rules.md`.
- The integration CI job's timeout is raised to 45 minutes for the real-time reference suites.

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

- Workspace layout for F4 and later phases (`WorkspaceLayout`, design spec §4, §7 and
  §13.1). The dock now sits under the editor and the right pane runs full height. Panes use the
  spec's pixel sizes (side panes 264 and 384 px, 232 and 344 at 1360 px and below, with their
  minimums and maximums; centre at least 480; dock 236, up to 60 % of the centre), so the side
  panes keep their width on a wide monitor. Each pane collapses with its header button,
  `Ctrl Shift 1` / `2` / `3` or by dragging its separator; sizes and collapsed state are saved in
  this browser (`zoralogic-workspace-layout`, kept after sign-out). Below 1024 px the workspace
  shows a read-only view the screen provides, or a note to open a larger screen.
  `useWorkspacePanels()` lets other buttons open or close a pane, and the component workbench
  shows the layout with sample panes. At 1024 px the Runs pane opens as a sheet over the editor.
  `F6` moves between the panes, from a separator too, and the workspace has its own shortcuts
  sheet. The design spec now says the workspace needs a keyboard and
  a mouse or trackpad; touch is not supported for now.
- Postgres schema with SQLAlchemy 2 and Alembic (ADR-0014), and `make migrate` and `make seed`.
- The worker runs Taskiq on Redis Streams behind `JobQueue` (ADR-0015) and sends account email
  idempotently, with retries and a dead-letter stream.
- `auth.v1`, `organizations.v1`, `projects.v1` and the session policy in `docs/specs`.
- `GET /ready` checks Postgres and Redis.
- Mailpit in Compose for local email.

- Plants screens (phase F2): `/plants` catalogue and `/plants/[id]` with the plant drawing, the
  golden trace playing in step with it, an I/O map with values at the cursor, scenarios and
  faults, and assertions with the fixed safety rules marked; loading, empty, error, not-found
  and offline states. **Plants** in the nav rail.
- Reusable `PlantView` (a symbol for every diagram symbol, state in words, FAULT INJECTED
  frames), `TraceViewer` (digital and analog rows, fault and operator lanes, failure windows,
  "should have read" lines, zoom, pan, keyboard, virtualised rows), `PlaybackControls` and a
  slider primitive, all fed by a `TraceStore` that also takes streamed chunks for live runs.
- Plant tests: units and components in Vitest, Playwright end-to-end from recorded API
  responses, a live suite against the real API, and a 90 s × 20 signal performance test.
- Interface design for the plants screens (design spec §11, `docs/design/mockups/plants.html`).

- Plant simulator (phase B2, `aiplc-simulator` 0.2.0): `plant.v1` definitions in YAML checked
  by JSON Schema and semantic rules, a content hash as each plant's version, a component library
  (motor with run feedback, pump, valve, tank, level switch, level sensor), a fixed-step engine
  served to the PLC runtime over Modbus TCP, scripted operator actions, fault injection (stuck
  sensor, failed sensor, jammed actuator, E-stop mid-cycle) and `trace.v1` traces with full
  provenance.
- A temporal assertion language (`always`, `never`, `eventually … within … after`,
  `after … within … until`) with failing windows, and the fixed safety rules (E-stop, interlocks,
  start-up) applied in code to every run.
- `ScenarioRunner`, which compiles, uploads and runs a program on the real runtime against a
  plant scenario and returns the judged trace, and the `aiplc-sim` command (`run`,
  `check-reference`, `regen-reference`, `check-known-bad`).
- Reference plants `motor-start-stop` and `tank-fill-drain`, each with a golden program,
  known-bad programs that fail their named assertions, and committed reference traces checked
  for equivalence in CI.
- `plants.v1` API: `GET /v1/plants`, `GET /v1/plants/{plant_id}` (with the applied safety rules
  and an ETag) and `GET /v1/plants/{plant_id}/reference-trace` (`docs/specs/plants.md`).
- Specs and schemas: `plant-format.md`, `trace-format.md`, `safety-rules.md`, `plants.md`,
  `schemas/plant.schema.json` and `schemas/trace.schema.json` with valid and invalid examples.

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

- The specification message API documents JSON errors before streaming and typed events
  once streaming begins. Drafts reserve space for every emergency-stop exercise, and
  generated exercises avoid scenario IDs already in use.
- Reconnecting at or past a finished run's last event closes the WebSocket normally
  without replaying the final event.
- The run workspace explains when an agent run ends before generating a program. It avoids
  empty program requests and keeps the internal specification bench out of manual plant selection.
- New agent rounds clear earlier traces, drawing errors and progress while keeping the run log
  and event sequence. Manual runs keep their progress across reconnects.
- `.env.example` now loads as written: `AIPLC_API_CORS_ORIGINS` is a JSON list, and blank
  secrets mean "unset".
