# Frontend Implementation Roadmap — Zoralogic

**Version:** 1.0 · **Created:** 2026-12-17 · **Status:** Approved (2026-12-17)
**Companion documents:** [`roadmap-index.md`](./roadmap-index.md) · [`backend-roadmap.md`](./backend-roadmap.md) · [`ai-plc-ui` skill](../../.claude/skills/ai-plc-ui/SKILL.md)

---

## How to Use This Roadmap

This is the frontend execution tracker. Phase IDs (`F0`–`F13`) are permanent and paired with the
backend phases of the same number (index §3). Work `Fn` after `Bn`, one phase per work session.

### Rules

1. **Every phase names the backend contract it consumes** (`runs.v1`, not "connect to the API").
2. **A phase does not start before its contract is published**, except the parts marked "can start
   before backend" (index §6), which build against fixtures that conform to the draft schema.
3. **The `ai-plc-ui` skill is mandatory** for every phase: read it first, follow its workflow and
   pass its pre-delivery checklist.
4. **Authorization is enforced by the server.** Hiding an action is a usability aid, never a
   security measure; every phase handles a server denial gracefully.
5. **Loading, error, empty and disconnected states are scope, not polish.** They appear in every
   Definition of Done.
6. **Generated code is always shown with its verification status and the draft label.**
7. **Testing is part of every phase.**

### Phase template

Each phase has: status line (backend pair, can start before backend, target window) · Objective ·
Scope · References · Backend dependencies · Screens, routes and components · State management and
data fetching · API calls · Live-run and real-time considerations · Accessibility and `ai-plc-ui`
checks · Testing requirements · Integration dependencies · Definition of Done · Exit criteria ·
Deferred items. **Implementation notes** are added when the phase closes.

### Application structure

One Next.js 16 application (`apps/web`, App Router):

```text
/                          → landing; signed-in users go to /projects
/sign-in, /sign-up         → our own sign-in and sign-up screens against auth.v1 (F3)
/playground                → scratch Structured Text editor with compile feedback (F1)
/plants, /plants/[id]      → plant catalogue, plant view, trace playback (F2)
/projects                  → project list (F3)
/projects/[id]             → project workspace: describe, spec, program, runs (F4–F6)
/projects/[id]/runs/[run]  → run view: live stages, plant, trace, report (F4–F5)
/reports/[run]             → read-only verification report, printable (F7–F8)
/benchmark                 → benchmark results (F7, F11)
/targets, /deployments     → hardware targets and deployment (F9)
/settings                  → account, usage, limits and privacy (F3, F12)
/terms, /privacy           → public policy texts (F12)
/admin                     → platform administration console, staff only (F13, ADR-0018)
/workbench                 → development-only component workbench (F0)
```

### Shared technical baseline (set in F0, used everywhere)

- Server state: TanStack Query; UI state: local state, Zustand only for workspace layout.
- API: typed client generated from the API's OpenAPI document (`openapi-typescript` +
  `openapi-fetch`) into `packages/ts-contracts`, with a CI drift check.
- Live data: one WebSocket client hook with reconnect and replay (F4); streamed spec replies over
  fetch streaming (F5).
- Components: shadcn/ui restyled through design tokens; domain components in
  `src/components/<domain>/`.
- Tests: Vitest + Testing Library for units and components; Playwright for end-to-end from F3.

---

## Phase Map

| ID  | Phase                                         | Backend pair | Can start before backend?          | Status      |
| --- | --------------------------------------------- | ------------ | ---------------------------------- | ----------- |
| F0  | Frontend Foundation & Design System           | B0           | Design system yes; client after B0 | COMPLETE    |
| F1  | Structured Text Editor & Compile Feedback     | B1           | Editor and grammar yes             | COMPLETE    |
| F2  | Plant Catalogue, Plant View & Trace Viewer    | B2           | Symbols and viewer with fixtures   | COMPLETE    |
| F3  | Authentication & Projects Workspace           | B3           | No                                 | COMPLETE    |
| F4  | Run Workspace (manual verification)           | B4           | Layout only                        | COMPLETE    |
| F5  | Describe, Confirm Spec & Agent Runs           | B5           | No                                 | COMPLETE    |
| F6  | Ladder Diagram View                           | B6           | Renderer with fixtures             | COMPLETE    |
| F7  | Reports, Benchmark View & Demo Readiness      | B7           | No                                 | PARTIAL     |
| F8  | Export & Printable Reports                    | B8           | Print styles yes                   | COMPLETE    |
| F9  | Deploy & On-site Approval                     | B9           | No                                 | PARTIAL     |
| F10 | Plant Composer Review                         | B10          | No                                 | COMPLETE    |
| F11 | Evaluation Dashboard                          | B11          | Layout only                        | PARTIAL |
| F12 | Beta Readiness                                | B12          | Partially                          | PARTIAL     |
| F13 | Platform Administration Console (before F12)  | B13          | Design and layout only             | COMPLETE    |

---

# F0 — Frontend Foundation & Design System

**Status:** COMPLETE · **Backend pair:** B0 · **Can start before backend:** design system yes; API client after B0 · **Target window:** 18–23 Dec

## Objective

Approve the design system and build the foundation every screen composes from: tokens,
components, application shell, typed API client and the canonical loading, error and empty states.

## Scope

- **Design system** through the `ai-plc-ui` workflow: direction with `frontend-design`, tokens
  checked with `ui-ux-pro-max`, persisted to `apps/web/design-system/`; **approved by Haneef
  before any screen is built**.
- Tokens as CSS variables in `globals.css` (`@theme`), light and dark themes, semantic colours per
  the skill's section 3; self-hosted fonts.
- shadcn/ui primitives restyled: button, input, select, textarea, dialog, alert dialog, tabs,
  table, toast, tooltip, badge, dropdown, resizable panels, skeleton, scroll area.
- Domain primitives: `TagChip` (tag + address), `StatusBadge` (icon + text), `VerificationBadge`,
  `DraftLabel`, `EmptyState`, `ErrorState`, `ConnectionIndicator`.
- Application shell: header, navigation, workspace pane layout (static).
- Typed API client generated from `apps/api/openapi.json`; error envelope parsed into a typed
  `ApiError` (with `retryable` and `request_id`); TanStack Query provider with retry defaults.
- Component workbench at `/workbench`, development only (404 in production).
- Playwright installed with one smoke test.

## References

[`ai-plc-ui` skill](../../.claude/skills/ai-plc-ui/SKILL.md) · `docs/specs/api-conventions.md` (B0) · Next.js 16 bundled docs

## Backend dependencies

**Consumes from B0:** the OpenAPI document, `GET /health`, the error envelope and `X-Request-ID`.

## Screens, routes and components

| Route         | Screen                                                     |
| ------------- | ---------------------------------------------------------- |
| `/`           | Placeholder landing in the approved design                 |
| `/workbench`  | Every component in default, loading, error, empty states   |

## State management and data fetching

TanStack Query for server state (sensible retries; no retry on 4xx); no global store; documented
rule that live run data (F4) flows through the run-events hook, not ad-hoc polling.

## API calls

`GET /health` (proves the client end to end).

## Live-run and real-time considerations

`ConnectionIndicator` designed here (connected, reconnecting, offline) for reuse in F4.

## Accessibility and `ai-plc-ui` checks

Contrast AA in both themes for every token pair; focus ring visible on every primitive; reduced
motion respected; no raw hex in components (lint rule or grep check in CI).

## Testing requirements

| Level       | Requirement                                                        |
| ----------- | ------------------------------------------------------------------ |
| Unit        | Error envelope parsing; API URL helpers                            |
| Component   | Every primitive in its states; keyboard interaction for dialog, tabs, dropdown |
| E2E         | Smoke: landing renders, `/workbench` 404 in a production build     |
| Integration | Generated client calls `/health`                                   |

## Integration dependencies

B0 DoD item 6 (OpenAPI export and envelope).

## Definition of Done

1. [x] Design system proposed, approved by Haneef and persisted.
2. [x] Tokens, themes and fonts in place; no raw hex in components.
3. [x] Primitives and domain primitives built and shown in the workbench in all states.
4. [x] Typed client generated with a CI drift check; `ApiError` handling shared.
5. [x] Application shell layout in place.
6. [x] Playwright smoke test runs in CI.
7. [x] `ai-plc-ui` pre-delivery checklist passes.

## Exit criteria

- Later phases compose screens from these parts without inventing primitives.

## Deferred items

- Marketing site beyond a simple landing.

## Implementation notes (2026-12-17, phase closed)

- **Branch:** `feature/f0-design-system`. Started before B0 closed: B0's only open item is the
  laptop `docker compose` check, which F0 does not use; F0 consumes only the OpenAPI document and
  error envelope (B0 DoD 6, done). Recorded as a deviation from the B0 → F0 order.
- **Design system** in `apps/web/design-system/MASTER.md`, direction "Control cabinet". Decided by
  Haneef: one hued brand accent (teal-cyan) for primary actions and focus; Atkinson Hyperlegible
  Next and Mono, self-hosted; magenta for "energised". The palette came from an external design
  agent and was checked against `ai-plc-ui` §3 and WCAG AA (60 pairs per theme pass). The agent's
  fonts (Mona Sans, Commissioner, Red Hat Mono) were not adopted; its size scale was. Its 80 ms
  motion was raised to 120 ms (`ai-plc-ui` §7) and its Title Case labels replaced by sentence case.
- **Tokens:** `globals.css` holds both themes; shadcn variable names map onto the Zoralogic tokens.
  `src/app/tokens.test.ts` asserts AA for every listed pair in both themes and the accent's hue
  separation from the semantic colours. An ESLint rule rejects raw colour literals in `src/`.
- **Typed client:** new `packages/ts-contracts` (`@aiplc/ts-contracts`) generated with
  `openapi-typescript`; drift check in CI and `make check`. The root `pyproject.toml` excludes
  `packages/ts-*` from the uv workspace (uv expects a `pyproject.toml` in every member).
  `src/lib/api/` adds `openapi-fetch` with an `X-Request-ID` middleware, `ApiError`, `unwrap()`
  and TanStack Query defaults (retry only retryable errors, at most three, with backoff).
- **Primitives:** the shadcn CLI imported `cn` from an unrelated npm package and added
  `next-themes`; both were removed. Imports use `@/lib/utils`, and the toaster uses the project's
  own theme hook. Animations were stripped; skeletons are static.
- **Shell:** header with live API status (`GET /health` every 30 s), nav rail (workbench link only
  outside production), resizable workspace panes and a skip link. `/` shows the empty workspace;
  `/workbench` shows every primitive in every state in both themes and returns 404 in production.
- **Tests:** Vitest unit and component projects (jsdom, Testing Library), 223 tests; live client
  tests run when `AIPLC_API_URL` is set and passed against a local API. Playwright smoke test
  (production build: landing and API status render, `/workbench` is 404) runs in a new CI `e2e`
  job. `make check` passes. Checked in Chromium at 1440 and 1024 px in both themes, including
  focus, menus, the alert dialog and the API-offline state.
- **`ai-plc-ui` §8 checklist:** passed. Phone view is not relevant to F0's screens.

---

# F1 — Structured Text Editor & Compile Feedback

**Status:** COMPLETE (`feature/f1-st-editor`, 17 Dec) · **Backend pair:** B1 · **Can start before backend:** editor and grammar yes · **Target window:** 2–6 Jan

## Objective

A Structured Text editor that feels native to PLC engineers and shows real compiler diagnostics
inline.

## Scope

- Monaco editor (`@monaco-editor/react`), lazy-loaded; Monarch grammar for IEC 61131-3 ST
  (keywords, types, `%IX`/`%QX` addresses, time literals `T#5s`, comments); bracket matching,
  folding, snippets for common blocks (TON, CTU, CASE).
- Compile on demand (button and shortcut) and debounced after typing stops.
- Diagnostics as editor markers and in a problems list, linked to lines.
- Editor themes from the design tokens (light and dark).
- `/playground`: scratch editor with example programs; compiler version shown.
- Reusable `<StEditor>` component for F4 onward.

## References

[Interface design §5.3, §5.4, §6](../design/spec.md) (approved; mockup `docs/design/mockups/playground.html`) · [`ai-plc-ui` §5.3](../../.claude/skills/ai-plc-ui/SKILL.md) · `toolchain.v1` (B1)

## Backend dependencies

**Consumes `toolchain.v1`** from B1: compile diagnostics and toolchain info.

## Screens, routes and components

| Route / component  | Purpose                                                  |
| ------------------ | -------------------------------------------------------- |
| `/playground`      | Scratch editor, examples, compile, problems list         |
| `<StEditor>`       | Editor with grammar, markers, read-only and diff modes   |
| `<ProblemsList>`   | Diagnostics with severity icons and line links           |

## State management and data fetching

Editor content local; compile as a TanStack Query mutation; latest result wins (stale requests
ignored).

## API calls

`POST /v1/toolchain/compile` · `GET /v1/toolchain/info`

## Live-run and real-time considerations

Compiling state shown without blocking typing; network or timeout errors shown in the problems
area with a retry.

## Accessibility and `ai-plc-ui` checks

Monaco's accessibility mode works with screen readers; problems list keyboard-navigable;
severities use icon plus text, not colour alone.

## Testing requirements

| Level     | Requirement                                                           |
| --------- | --------------------------------------------------------------------- |
| Unit      | Grammar tokenisation fixtures; diagnostic-to-marker mapping           |
| Component | Problems list states; compile error and network error states          |
| E2E       | Type an error, compile, marker appears on the right line; fix clears it |

## Integration dependencies

B1 published; B1 sandboxed compile reachable from the dev API.

## Definition of Done

1. [x] ST grammar highlights the reference programs correctly.
2. [x] Real diagnostics appear inline and in the problems list.
3. [x] Loading, error, empty and offline states implemented.
4. [x] `<StEditor>` reusable, including read-only and diff modes.
5. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P1 integration expectation (index §4) passes.

## Deferred items

- Language server features (go to definition, autocomplete of tags) — candidate after F5.
- "Show in trace" banner for `<StEditor highlight>` (F4; the highlight decorations exist).
- Status bar details popover with the image digest (design spec §5.8): F1's compiler item opens
  the Compiler tab instead. Build the popover with F4's status bar, when a popover primitive is
  added.
- "Changes between rounds" version select in the diff view (F4/F5).

## Implementation notes (2026-12-17, phase closed)

- **Branch:** `feature/f1-st-editor`. B0 was closed first (laptop check confirmed by Haneef), so
  F1 follows B1 with no order deviation. No gating ADRs; F1 consumes `toolchain.v1` unchanged.
- **Gap closed in B1:** the API did not expose `Retry-After` to browsers (CORS), so the 429
  countdown could not work. Fixed in the API with a test; recorded under B1.
- **Monaco:** `monaco-editor` 0.58 with `@monaco-editor/react` 4.7, self-hosted through
  `loader.config({ monaco })` (never the CDN, so the demo works offline). Loaded on first use with
  a static skeleton; only the editor features the playground uses are imported; the editor worker
  is bundled with `new URL(…, import.meta.url)` and works under Turbopack.
- **Grammar** (`st-language.ts`): Monarch, case-insensitive; keywords, elementary types and
  standard FBs, numbers, time literals, strings, booleans, `%I/%Q/%M` addresses (drawn as plates),
  both comment forms; folding on block pairs; snippets `ton`, `tof`, `ctu`, `case`, `if`, `var`.
  The tests run Monaco's real tokenizer in jsdom over every example. `(*` is not auto-closed:
  Monaco cannot type over a two-character `*)`, which left a stray closer (found in the browser).
- **Theme:** built at runtime from the CSS tokens (quiet syntax palette, diff tints), so no raw
  colour appears in components; it rebuilds when the app theme changes.
- **Diagnostics:** only from the compiler. Markers use the compiler's span (end column
  exclusive); each line gets a tint, a gutter icon by worst severity and the messages, unchanged,
  at the line end. `line: null` is drawn as an "End of file" row after the last line. The real
  compiler stops at the first parse error, so the mockup's mix of a parse error and semantic
  errors cannot occur; the recorded "mixed" fixture is an undeclared variable plus a narrowing
  warning.
- **`<StEditor>`:** `edit`, `readonly` and `diff` modes (Monaco diff editor, inline by default,
  side by side from 900 px, hunk navigation, "+n −m lines"); `diagnostics`, `stale` (45 % dim),
  `highlight` and `selection` decorations; one Monaco model per `path`, so undo history and
  markers never cross documents. Ctrl/⌘ B and F7 compile, Ctrl Shift M focuses the problems list.
- **Compile state** (`useCompile`): a TanStack mutation; one request at a time (a second request
  waits and compiles the latest text); a result for changed text is ignored; compile 1.5 s after
  an edit (not on load), persisted switch, paused while offline, rate-limited or over 64 KiB;
  the 429 countdown uses `Retry-After` (30 s if missing); a new document starts from "not
  compiled".
- **`<ProblemsList>`:** every state in design spec §5.4 and §6: nothing compiled, not compiled,
  clean (with the compiler that produced it), errors, warnings note, end-of-file note, stale
  (60 %), compiling with elapsed time, 429 banner, 503/504 error state with Retry and request id,
  413 without Retry, offline with the result's time, read-only. A listbox (arrows, Home, End,
  Enter); results are announced politely.
- **`/playground`:** files pane (scratch file, five read-only examples, all compiling clean on
  strucpp 1.0.0), toolbar, editor, Problems and Compiler dock tabs, status bar, empty state
  (start blank, paste, open or drop a `.st` file, examples), shortcuts sheet (`?`). The scratch
  file lives in `localStorage` (in memory if storage is blocked) with a new id on every
  replacement; replacing one with work in it asks first ("Keep my file" focused). Composed from
  the resizable primitives, not `WorkspaceLayout`, because the playground has no right pane; the
  files pane starts collapsed below 1280 px and its content is not rendered while collapsed.
- **`StatusBar`** (`components/shell/status-bar.tsx`) is shared; `AppShell` gained a `statusBar`
  slot so the bar spans the window below the nav rail and is the page's contentinfo landmark.
  Deviation from §5.8: the compiler item opens the Compiler tab (same details from
  `GET /v1/toolchain/info`) instead of a popover; the runtime version is shown in that tab, not
  the bar, as nothing runs in the playground. Deferred above.
- **Not built:** the `?state=` query in the design's state table is a mockup device. A result
  announced while the Compiler tab is open is not read out (the live region is in the hidden
  Problems panel); the toolbar badge and status bar still show it.
- **Tests:** Vitest 439 passing (22 files), including the grammar on the real tokenizer,
  diagnostic mapping, decorations, the compile hook with fake timers, every problems-list state,
  the playground (Monaco stubbed at the component boundary) and the summary labels. Playwright:
  `e2e/playground.spec.ts` drives every compile state with responses recorded from the real API
  (`e2e/fixtures/compile/`); 15 tests in the CI `e2e` job, stable over three repeats.
  `e2e/playground.live.spec.ts` runs against the real compiler when `AIPLC_API_URL` is set: an
  undeclared variable and a syntax error are each marked on the right line with the compiler's
  message and clear when fixed, and every example compiles clean; 7 tests passed in this session
  against strucpp 1.0.0, and the CI Docker integration job now runs them. `make check` passes.
- **Browser check:** Chromium at 1440 and 1024 px in both themes: empty, read-only, edited,
  compiling, errors, end of file, diff, shortcuts and replace dialogs; keyboard order (skip link,
  header, nav, files, toolbar, editor), visible focus, Ctrl Shift M and Esc between editor and
  list, reduced motion (spinners stop). Monaco keeps Tab for indenting; Ctrl M (⌃⇧M on macOS)
  lets Tab leave the editor, and the sheet lists it.
- **`ai-plc-ui` §8 checklist and `ui-ux-pro-max` quick reference §1–3:** passed. "Generated code
  shows its verification status" does not apply (no generated code in F1); phone view is not
  relevant to an editing tool.

---

# F2 — Plant Catalogue, Plant View & Trace Viewer

**Status:** COMPLETE (`feature/f2-plant-trace-viewer`, 17 Dec) · **Backend pair:** B2 · **Can start before backend:** symbols and viewer with schema-conforming fixtures · **Target window:** 14–20 Jan

## Objective

Show plants the way engineers read them, and play back traces with the plant and signals moving
in sync. These views become the live panes of every run.

## Scope

- Plant symbol library (SVG, simplified P&ID style): one symbol per `plant.schema.json` diagram
  symbol (tank with level fill, pump, valve, motor, level switch, level sensor, pushbutton,
  selector, E-stop, lamp); state by fill and label, never colour alone. (The conveyor
  placeholder was dropped on 17 Dec: no schema symbol exists yet; see Deferred items.)
- `<PlantView>` rendered from a `plants.v1` definition (layout hints in the definition).
- `<TraceViewer>`: logic-analyser style, digital signals as steps, analog as lines, shared time
  axis, cursor showing every value, zoom and pan, virtualised for long traces.
- Playback controller syncing plant view and trace cursor (play, pause, speed, scrub).
- `/plants` catalogue and `/plants/[id]` detail: I/O map table, scenarios, faults, assertions
  (safety rules marked as fixed), golden trace playback.

## References

[`ai-plc-ui` §5.4–5.5](../../.claude/skills/ai-plc-ui/SKILL.md) · `plants.v1`, `trace.v1` (B2) ·
[Interface design §11](../design/spec.md) (mockup `docs/design/mockups/plants.html`)

## Backend dependencies

**Consumes `plants.v1` and `trace.v1`** from B2.

## Screens, routes and components

| Route / component      | Purpose                                          |
| ---------------------- | ------------------------------------------------ |
| `/plants`              | Catalogue                                        |
| `/plants/[id]`         | Plant detail, I/O map, assertions, playback      |
| `<PlantView>`          | Plant diagram from a definition and live values  |
| `<TraceViewer>`        | Signals over time with cursor                    |
| `<PlaybackControls>`   | Play, pause, speed, scrub                        |

## State management and data fetching

Definitions and traces via TanStack Query (long cache, versioned by plant hash); playback state
local.

## API calls

`GET /v1/plants` · `GET /v1/plants/{id}` · `GET /v1/plants/{id}/reference-trace`

## Live-run and real-time considerations

`<PlantView>` and `<TraceViewer>` accept both a full trace (playback) and an incremental stream
(F4 live runs) through one data interface.

## Accessibility and `ai-plc-ui` checks

Text equivalents: I/O table with current values at the cursor; reduced motion shows static
states; injected faults labelled "FAULT INJECTED".

## Testing requirements

| Level     | Requirement                                                              |
| --------- | ------------------------------------------------------------------------ |
| Unit      | Trace sampling, cursor lookup, decimation                                |
| Component | Each symbol in each state; trace viewer with digital and analog signals  |
| E2E       | Open tank plant, play the golden trace, cursor and plant stay in sync    |
| Performance | 90 s trace with 20 signals renders and scrubs smoothly                 |

## Integration dependencies

B2's seed plants and reference traces.

## Definition of Done

1. [x] Symbol library and `<PlantView>` render both reference plants from their definitions.
2. [x] `<TraceViewer>` plays golden traces in sync with the plant.
3. [x] Catalogue and detail screens with all states.
4. [x] Components accept streamed data for F4.
5. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P2 integration expectation passes.

## Deferred items

- Plant layout editing (B10/F10 only shows composed plants, no free drawing).
- Conveyor symbol: until a conveyor component and diagram symbol are added to
  `plant.schema.json` (a bottling-line stretch plant, or B10).
- Plant time on the axis ("minutes of plant time"): not a display scale, which would relabel the
  seconds and contradict the shortened timer presets. Backend Candidate (B2 notes): run real
  presets faster than real time; then the axis shows plant time.

## Implementation notes (2026-12-17, phase closed)

- **Branch:** `feature/f2-plant-trace-viewer`. B2 was merged to `main` (PR #8) first, so F2
  follows its pair with no order deviation. No gating ADRs; F2 consumes `plants.v1` and
  `trace.v1`.
- **Decisions (Haneef, 17 Dec):** the time axis is seconds of trace time, as `trace.v1` stores it
  (design spec §5.5 corrected; plant time is a backend Candidate under B2, not a display scale);
  the conveyor symbol is deferred until the schema has one; the screens were built only after the
  design spec §11 and `docs/design/mockups/plants.html` were approved. The approval came with
  five fixes, all built: "Not triggered" is a neutral outline badge counted apart from "passed"
  ("6 passed · 3 not triggered"); the playback bar fits at 1024 px (the "Scenario" word and the
  duration move out of the bar at ≤ 1360 px, the tally into the badge's name and tooltip); I/O
  values never wrap and the description truncates with its full text in a tooltip; the E-stop's
  fault frame surrounds the symbol only, with the fault text below; plant time is the B2
  Candidate above. Polish from the same review is also built: the cursor chip hides the tick
  beneath it, the Checks column is wider, the catalogue has no selected row, and T1's label is
  clear of the inlet pipe.
- **Cross-side work (backend, in this branch):** the dashed "should have read" line comes from
  a new optional `signals[].actual_signal` that the simulator writes, so the viewer never
  re-derives the plant's bindings. Spec first (`trace-format.md` §7, schema), then the engine
  (simulator 0.3.0), the comparator, a mapping proof over the committed traces, all seven
  reference traces regenerated on the real compiler and runtime, and the regenerated OpenAPI and
  TS contracts. Recorded in B2's "Post-completion gap closure (2026-12-17, from F2)". The ghost
  is drawn only where the field is set (today `LS_HIGH` → `LSH.active`), is named in the legend
  and in the row's accessible description, and is never drawn for E-stop, jammed actuators,
  feedback or analog sensors.
- **Data:** `plantsQuery`, `plantQuery(id)` and `referenceTraceQuery(id, version, scenario)` in
  `lib/api/plants.ts`; the trace's key carries the plant's version hash and never goes stale.
  `plantQuery` casts its result to the contract's `PlantDetail` because openapi-fetch widens the
  interlock pair to an array.
- **Streaming (DoD 4):** `TraceStore` holds the trace in columns and takes either a whole trace
  (`fromTrace`) or a live header plus `append(chunk)` in the shape `trace-format.md` §6 promises
  F4, then `complete(...)`. A chunk is checked before it is applied (times increase, one value per
  sample per signal). Views read it with `useSyncExternalStore`; a test appends to a live store
  under `<PlantView>` and the viewer, and playback follows the newest sample until the user
  scrubs ("Follow live" returns).
- **`<TraceViewer>`:** tag chips and the value at the cursor (raw and engineering, e.g.
  "2010 · 20.1 %"); BOOL steps with outputs on in `energised` (fill and top edge), analog lines
  scaled from the I/O `scale`, percent, valve position or tank capacity; fault bands and
  operator ticks; failure windows as a flat `danger-surface` tint with a `danger` edge; zoom
  (buttons, + and −, Ctrl+wheel attached natively so it can prevent scrolling), pan by drag, fit;
  one tab stop for the plot with playback keys (Space, ← →, Shift ← → for one second, Home,
  End). Lines are decimated to first, min, max and last per pixel column; BOOL edges are all
  kept. Rows are virtualised (`@tanstack/react-virtual`, new dependency) above 40 rows; today's
  plants have 20, so they render plainly.
- **Playback:** `usePlayback` is the one clock for the plant, the trace, the I/O table and the
  status bar, on animation frames with an injectable clock for tests; state changes only when the
  cursor reaches a new sample. Speeds 0.25–4×, as in the approved design spec §11.3. `PlaybackControls` adds the restyled Radix slider (`ui/slider.tsx`) with
  fault marks and "X seconds of Y"; its key handler runs before Radix's, so the slider moves one
  sample (Shift one second) like the plot.
- **`<PlantView>`:** drawn from `definition.diagram` with orthogonal pipes and dashed signal
  links; every device's state in words beside its symbol; faults from the trace's events at the
  cursor. Static, so reduced motion changes nothing. Its `role="img"` name lists every device
  state.
- **Screens:** `/plants` (table, row click opens, skeleton, error with retry, empty) and
  `/plants/[id]?scenario=` (header with provenance, playback bar with scenario picker and the
  golden result, plant and trace, tabs for the I/O map with values at the cursor, scenarios and
  faults, assertions with the fixed safety rules locked and interlocks; 404 plant, unknown
  scenario with the plant's scenarios to pick, trace error with retry, offline banner; status
  bar). Next 16 `cacheComponents` needs `params` read inside `<Suspense>`, so the page passes the
  promise to a client component that calls `use(params)`. **Plants** joined the nav rail.
- **Tests:** Vitest 534 passing (31 files): trace maths, the store (including rejected chunks),
  playback with a fake clock, the viewer (digital, analog, fault, ghost, failure window, zoom,
  keys, virtualisation), each symbol in each state, the plant model and view, the format helpers
  and every screen state. Playwright `e2e/plants.spec.ts` (7 tests, responses recorded from the
  real API in `e2e/fixtures/plants/`): catalogue, playback at 4× with the plant, trace, I/O table
  and status bar agreeing at the cursor, scrubbing, the stuck-switch fault and ghost, the motor
  plant, 404, and the performance test. `e2e/plants.live.spec.ts` checks every plant and scenario
  from the real API (all signals and diagram items drawn, I/O table equal to the definition,
  "Golden passed", End reaches the last sample); it passed in this session and CI's Docker job
  now runs it beside `playground.live`.
- **Performance:** a synthetic 90 s × 20 signals trace at 10 ms steps (9,000 samples) through
  route interception, with a long-task observer over first render and 100 Shift+→ scrubs and an
  80 ms canary task to prove the observer works. Measured in this session on a production build:
  no long task in first render or scrubbing. The test fails on any scrub task over 100 ms or more
  than five over 50 ms.
- **Browser check:** Chromium at 1440 and 1024 px, light and dark, against the real API:
  catalogue, normal play, stuck-high-switch, E-stop mid-fill with the assertions tab, the motor
  plant's feedback-lost case; scenario switching updates the URL and restarts at 0; no console
  errors; reduced motion (nothing animates). The 404, unknown-scenario, error and offline states
  are covered by the component and end-to-end tests. The keyboard pass
  found the plot's focus ring hidden by `outline-none`, and the speed options (22 px), the
  narrow golden badge (23 px) and the slider thumb under the 24 px target size; all fixed (the
  thumb keeps its 14 px look with a 28 px hit area).
- **Workbench:** every symbol in every state, and a recorded fault trace with the ghost line and a
  sample failure window, playing with the plant. MASTER.md §8 lists the plant and trace
  components and the slider.
- **`ai-plc-ui` §8 checklist and `ui-ux-pro-max` quick reference §1–3:** passed. "Generated code
  shows its verification status" does not apply (the golden programs are reference programs, and
  their recorded result is shown); phone view does not apply (phones get run status, reports and
  approval history only).

---

# F3 — Authentication & Projects Workspace

**Status:** COMPLETE: merged to `main` (PR #11, 18 Dec) · **Backend pair:** B3 · **Can start before backend:** no · **Target window:** 24–28 Jan

## Objective

Our own sign-in and account screens, organisation context and the projects workspace, with
server-enforced access handled gracefully.

## Scope

Revised 17 Dec with ADR-0013: there is no auth provider SDK and no hosted sign-in page. Every
screen is ours and calls `auth.v1` through the same-origin `/api` rewrite (set up in B3). The web
app never stores tokens; the API's `HttpOnly` cookie is the session.

- Sign-up, sign-in (with the TOTP step when MFA is on), sign-out; verify-email, forgot-password
  and reset-password pages that read the token from the URL fragment; protected routes redirect
  to sign-in on `401` and return the user afterwards.
- Step-up dialog: on `403 reauthentication_required`, ask for the password or TOTP code, call
  `reauthenticate` and retry the action.
- Organisation context from `GET /v1/me`; organisation switcher; create a team organisation.
- `/projects`: list, search, create, rename, archive, restore; empty state for new users.
- Project overview shell at `/projects/[id]` (tabs for later phases).
- `/settings`: account basics, password change, MFA setup with recovery codes, active sessions
  with revoke, usage placeholder.
- `/settings/organization`: members, roles, invitations (owner and admin); accept-invitation page.
- **Remove the temporary `AIPLC_TOOLCHAIN_ALLOW_ANONYMOUS` flag** (B3): the playground sends the
  session like every other call; update its live test and the CI job.
- Playwright authentication fixture for later E2E tests (registers and verifies through Mailpit,
  or uses the B3 seed user).

## References

ADR-0013 (B3) · [`auth.v1`](../specs/auth.md), [`organizations.v1`](../specs/organizations.md),
[`projects.v1`](../specs/projects.md), [session policy](../specs/session-policy.md) (B3)

## Backend dependencies

**Consumes `auth.v1`, `organizations.v1` and `projects.v1`** from B3.

## Screens, routes and components

| Route              | Screen                                 |
| ------------------ | -------------------------------------- |
| `/sign-in`, `/sign-up` | Our forms, styled to the design system |
| `/verify-email`, `/forgot-password`, `/reset-password`, `/invitations/accept` | Token pages (token in the URL fragment) |
| `/projects`        | Project list                           |
| `/projects/[id]`   | Project overview (tabs placeholder)    |
| `/settings`        | Account, security (password, MFA, sessions) and usage |
| `/settings/organization` | Members and invitations           |

## State management and data fetching

Session state from `GET /v1/me` (TanStack Query); projects and members via TanStack Query;
optimistic rename with rollback on error. No token handling in the client.

## API calls

`auth.v1` (register, sign-in, MFA, sign-out, verification, reset, password, reauthenticate,
sessions, MFA) · `GET`/`PATCH /v1/me` · `PUT /v1/me/active-organization` · `organizations.v1` ·
`GET/POST /v1/projects` · `GET/PATCH /v1/projects/{id}` · `POST …/archive`, `…/restore`

## Live-run and real-time considerations

Expired session mid-action redirects to sign-in and returns the user to where they were.

## Accessibility and `ai-plc-ui` checks

Forms with visible labels and inline errors; password fields allow paste and managers, with a
show-password toggle; `autocomplete` attributes (`email`, `current-password`, `new-password`,
`one-time-code`); project and member lists keyboard-navigable.

## Testing requirements

| Level     | Requirement                                                              |
| --------- | ------------------------------------------------------------------------ |
| Component | Project list states; auth forms with validation and rate-limit errors; step-up dialog |
| E2E       | Sign up → verify (Mailpit) → create, rename, archive project; second user cannot open it (not-found screen); invite and accept |
| Security  | No tokens in `localStorage` or readable cookies; sign-out clears server-state caches |

## Integration dependencies

B3 API, worker and Mailpit running; B3 seed data.

## Definition of Done

1. [x] Sign-up, verification, sign-in (with TOTP), sign-out and password reset work; protected routes redirect.
2. [x] Projects list, create, rename, archive and restore work with all states.
3. [x] Cross-tenant access shows a not-found screen.
4. [x] Account security (password, MFA, sessions) and organisation members and invitations work.
5. [x] The anonymous compile flag is removed; the playground works signed in.
6. [x] E2E auth fixture available for later phases.
7. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P3 integration expectation passes.

## Deferred items

- Google sign-in and passkeys (B3 Candidate / Deferred).
- Candidates from F3 (not built; see the implementation notes): a nonce-based CSP (B12), a public
  marketing landing beyond the simple page, project delete, short "shared computer" sessions, and
  mandatory MFA for approvers (done in B9 for deployment approval).

## Handover from B3 (2026-12-17)

- **Done in B3 (cross-side, AGENTS.md Part 4).** `next.config.ts` rewrites `/api/:path*` to
  `AIPLC_API_ORIGIN` (read at build time; replaces `NEXT_PUBLIC_API_URL`), and the API client's
  base URL is `${location.origin}/api`. The playground and plants live tests and the CI
  integration job already go through the rewrite. No auth screens were built.
- **ASVS 5.0 items left to F3** (from B3's checklist; each needs a screen, not an API change):
  `type=password` fields with paste and password managers allowed (V6.2.6, V6.2.7); a visible
  sign-out on every authenticated page (V7.4.4); after a password or MFA change, offer to end
  other sessions (V7.4.3); clear client state on sign-out, and decide on `Clear-Site-Data`
  (V14.3.1); security headers on the web origin, which also covers `/api`: CSP with
  `frame-ancestors`, `X-Content-Type-Options: nosniff` and `Referrer-Policy` (V3.4.3 to V3.4.6).
  HSTS belongs to the TLS edge (B12).
- **Behaviour to handle.** Ending another session (and revoke-others) answers
  `403 reauthentication_required` when the last password or TOTP entry is over 10 minutes old,
  like MFA changes; the step-up dialog covers it. Re-authentication, MFA on and MFA off rotate
  the session cookie; the browser picks the new one up with no client work.

## Implementation notes (2026-12-18, phase closed)

- **Branch:** `feature/f3-auth-projects-workspace`, after B3 and the modular restructure (both
  merged). Gating ADRs 0013, 0014, 0015 and 0017 are Accepted. No order deviation.
- **Decisions taken with the developer (18 Dec).** (1) `/` is a simple public landing for
  signed-out visitors (what Zoralogic does, Sign in, Create account, the plant catalogue);
  signed-in visitors go to `/projects`. (2) A static CSP at ASVS L2 from `next.config.ts`
  `headers()`, with `'unsafe-eval'` only under `next dev`, plus `nosniff` and
  `Referrer-Policy: strict-origin-when-cross-origin`; a Playwright test fails on any
  `securitypolicyviolation` on the landing, sign-in, projects and the playground editor.
  (3) Design spec §12 written first, then built. (4) Sign-out clears the query cache, the
  playground drafts and a pending invitation token; theme and UI flags stay; the same clearing
  runs on a 401 and when the sign-out call fails; other tabs follow over `BroadcastChannel`; a
  confirmation appears when the playground has unsaved work; no `Clear-Site-Data` (`auth.md`
  §12.2).
- **Specs first.** `docs/design/spec.md` §12 (every F3 screen, state and the keyboard);
  `auth.md` §12 (protected routes and a safe `next`, what sign-out clears, the security
  headers); `toolchain.md` and `auth.md` §9/§11 lose the anonymous flag.
- **Session layer.** `GET /v1/me` through TanStack Query (`null` on 401). `src/proxy.ts`
  redirects protected routes (`/projects`, `/settings`, `/playground`) to
  `/sign-in?next=…` when there is no session cookie; it only sees the cookie, so the client
  handles the rest: any 401 (query or mutation), or `me` answering "signed out" on a protected
  page (a stale cookie), clears client state, calls sign-out to drop the stale cookie and goes to
  `/sign-in?next=…&reason=expired`. `next` is accepted only as a same-origin path. Step-up
  (`useStepUp`) retries an action once after the password or TOTP dialog; Cancel has the initial
  focus.
- **Found in the browser, fixed.** (a) Every `BroadcastChannel` object hears the others in the
  same tab, so a tab acted on its own sign-out message and raced its redirect; messages now carry
  a per-tab id. (b) The not-found screen's title was a paragraph; it is the page's `h1`.
  (c) `usePathname` in the root providers broke prerendering under `cacheComponents`; the
  stale-cookie check reads `window.location` in an effect.
- **Screens.** Sign-in (password, then TOTP or a recovery code), sign-up, forgot password, and
  the token pages (verify, reset, accept invitation) reading `#token=` and removing it from the
  address bar; an unverified-email banner with resend; header organisation switcher and account
  menu (Sign out on every authenticated page); create a team organisation. `/projects`: URL-kept
  filter and Active/Archived, cursor Load more, create dialog, inline rename with optimistic
  update and rollback, archive with Undo, restore, every empty/loading/error/offline state.
  `/projects/[id]`: overview shell with the not-found screen for 404. `/settings`: display name,
  password change, two-step verification (key and a QR code drawn locally to SVG with `uqr`,
  recovery codes with copy and download, regenerate, turn off), sessions with sign-out per row and
  for all others, usage placeholder. `/settings/organization`: rename, members with the role
  changes and removals the caller's role allows, leave, invitations (send, list, revoke), and the
  personal-organisation explanation. The server decides; the UI only hides what the role cannot do.
- **Cross-side work (recorded under B3 as "F3 follow-up").** The anonymous compile flag is
  removed from the API, settings, tests, `.env.example`, the guide and CI. The API now sends its
  own `nosniff` and a no-content CSP: Next.js `headers()` does not reach rewritten `/api`
  responses, which the B3 handover had assumed.
- **ASVS 5.0 items closed here** (rows updated in B3's checklist): V6.2.6/6.2.7 password fields;
  V7.4.4 visible sign-out; V7.4.3 the offer to end other sessions after an MFA change (a password
  change already ends them); V14.3.1 client state cleared on sign-out; V3.4.3–3.4.6 headers on
  pages and on `/api`, with V3.4.3 met at L2 using `'unsafe-inline'` scripts. HSTS stays with B12.
- **Tests.** Vitest: routes and the `next` sanitiser, query 401 handling, field errors, the
  step-up dialog (retry once, cancel, code first with MFA), sign-out clearing (localStorage keeps
  only the theme and compile flag) and tab messages, optimistic rename rollback, permissions,
  user agents, time. Playwright (mocked, `e2e` job): guards, two-step sign-in returning to
  `next`, 401 and 429 messages, expired session, sign-out clearing, project states and the
  not-found screen, CSP violations and headers, and the playground signed in. Playwright live
  (integration job, real API, worker and Mailpit): `auth.live` (sign up → Mailpit → verify →
  personal organisation → sign out; reset password; no session data readable by scripts),
  `projects.live` (create, rename, archive; another user gets the not-found screen and a 404),
  `organizations.live` (invite and accept from the email), `mfa.live` (turn on with a real TOTP
  code, sign in with a recovery code and with a code), and `playground.live` signed in. All 48
  pass locally against the real stack; four registrations per run, and the seed user's session is
  reused per worker to stay inside the sign-in limit.
- **E2E auth fixture** (`e2e/fixtures/auth.ts`, for later phases): `signInAsSeedUser(page)`,
  `newVerifiedUser(request, label)` (register, read the Mailpit email, verify), `signIn`,
  `tokenFromMail`, `totp`, and `apiPost` with the right Origin. Mocked specs use
  `e2e/fixtures/session.ts` (`mockSignedIn`, `mockSignedOut`).
- **CI.** The integration job starts Mailpit and the worker, seeds with a per-run
  `AIPLC_SEED_PASSWORD`, and runs `playwright test live security`.
- **`ai-plc-ui` checklist:** passed. Tokens only; colour with meaning and text (Verified, On,
  Archived, Owner); every list has empty, loading, error and offline states; forms have visible
  labels, inline errors and `autocomplete`; focus goes to the safe choice in confirmations; checked
  in a browser at 1440 and 1024 px in both themes (screenshots in `docs/design/screenshots/`,
  `landing-*`, `auth-*`, `projects-*`, `settings-*`).
- **Candidates / Deferred.** Nonce-based CSP (B12); a public marketing landing beyond the simple
  page; project delete; short "shared computer" sessions (session policy); mandatory MFA for
  approvers (done in B9 for deployment approval, ASVS V6.3.3).

---

# F4 — Run Workspace (manual verification)

**Status:** COMPLETE (`feature/f4-run-workspace`, 18–21 Dec) · **Backend pair:** B4 · **Can start before backend:** pane layout only · **Target window:** 2–8 Feb

## Objective

The core workspace: write or paste Structured Text, verify it against a plant with faults, watch
it live, and read a report the engineer can trust.

## Scope

- Project workspace layout per the interface design §3 and §13 (decided 17 Dec, confirmed at the
  start of F4 on 18 Dec): resizable panes (program and plant I/O left, editor centre with the
  evidence dock below it holding assertions, trace and plant, problems and the run log; runs
  right, where F5 puts the agent), a run bar on top, keyboard shortcuts.
- Program drafts (added 18 Dec): a server draft per user and project (`runs.v1` §1a), Autosave on
  by default, a local recovery copy in IndexedDB, conflicts shown side by side.
- Program versions: save, list, open, diff (read-only).
- Run: choose plant, start (idempotency key per click), cancel; queue position and stage timeline.
- Live view: `useRunEvents` WebSocket hook with reconnect and replay by sequence number; live
  plant and trace from F2 components; run log.
- Verification report: outcome, verification level, each assertion with plain-language rule,
  status icon and link to its failing trace window, scenarios and faults covered, provenance
  block, draft label.
- Run history list; usage remaining.

## References

[Interface design §3–§5, §13](../design/spec.md) (approved; mockup `docs/design/mockups/workspace.html`) · [`ai-plc-ui` §5.1, §5.5, §5.7](../../.claude/skills/ai-plc-ui/SKILL.md) · `runs.v1`, `run-events.v1` (B4) · [Index §5](./roadmap-index.md)

## Backend dependencies

**Consumes `runs.v1` and `run-events.v1`** from B4.

## Screens, routes and components

| Route / component            | Purpose                                         |
| ---------------------------- | ----------------------------------------------- |
| `/projects/[id]`             | Workspace with program, editor, runs            |
| `/projects/[id]/runs/[run]`  | Run view: live or completed                     |
| `<StageTimeline>`            | Queued → compiling → simulating → evaluating → outcome |
| `<VerificationReport>`       | Assertions, coverage, provenance, draft label   |
| `<RunHistory>`               | Past runs with outcomes                         |
| `useRunEvents()`             | WebSocket subscription with replay              |

## State management and data fetching

Run and report via TanStack Query; live events merged into the query cache by sequence number;
the final view always re-reads the stored report.

## API calls

`POST/GET /v1/projects/{id}/programs` · `GET /v1/programs/{id}` · `POST /v1/runs` ·
`GET /v1/runs/{id}` · `GET /v1/projects/{id}/runs` · `POST /v1/runs/{id}/cancel` ·
`GET /v1/runs/{id}/trace` · `GET /v1/runs/{id}/report` · `WS /v1/runs/{id}/events` · `GET /v1/me/usage`

## Live-run and real-time considerations

- Connection indicator always visible; reconnect replays missed events without duplicates.
- A run that finishes while disconnected shows the stored report on reconnect.
- Double-click on Run never starts two runs.
- Quota exhausted shows when the next run is available.

## Accessibility and `ai-plc-ui` checks

Pane resizing by keyboard; stage changes announced politely to screen readers; failed assertions
never shown in a success colour; report readable as plain text.

## Testing requirements

| Level     | Requirement                                                                      |
| --------- | -------------------------------------------------------------------------------- |
| Unit      | Event merge by sequence; replay de-duplication                                   |
| Component | Report with pass, fail, error, cancelled, timed-out outcomes                     |
| E2E       | Golden program passes and known-bad fails from the browser; cancel; disconnect and reconnect mid-run (network emulation) |

## Integration dependencies

B4 seed project; worker running locally.

## Definition of Done

1. [x] Workspace layout with programs, editor, runs.
2. [x] Runs start, stream live, cancel and complete with the report.
3. [x] Reconnect replays correctly; final view equals the stored report.
4. [x] All outcomes and states designed; draft label always present.
5. [x] Index §5 rows for P4 verified from the UI where they have a UI surface.
6. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P4 integration-complete.

## Deferred items

- Side-by-side comparison of two runs (candidate).
- Draft history (candidate).

## Implementation notes (F4)

**Decided with Haneef, 18 Dec.** The §3 layout with the 17 Dec pane sides (the scope line and
`ai-plc-ui` §5.1 were corrected); Run at the right end of the bar, Stop in the same place; a run
opens beside the draft and never replaces it; Run saves unsaved edits first; drafts in three layers.
In F5 the run history moves behind the Agent pane header's "Run history" button (F5 scope).

**Where things are.** `components/run/`: `workspace.tsx` (both routes), `run-bar.tsx`,
`stage-timeline.tsx`, `program-pane.tsx`, `evidence-dock.tsx`, `trace-panel.tsx`, `runs-pane.tsx`,
`verification-report.tsx` (takes a report and callbacks, ready for F7), `phone-views.tsx`.
`run-view.ts` and `assertion-results.ts` hold the rules without React. `/projects/[id]` is now the
workspace; rename, description and archive moved to the breadcrumb menu and the F3 overview page is
gone.

**Live events.** `useRunEvents` applies events once, by `seq`, and reconnects from the last one. On
the final event the run, report and trace are read again, so the finished view shows stored results
only. The WebSocket goes through the web app's `/api` rewrite.

**Drafts.** `DraftSync` (no React) does autosave, revisions and conflicts; `draft-registry.ts` keeps
one per user and project, because the workspace and the run route edit the same draft. The IndexedDB
copy is written on every change. Sign-out asks first, then clears; an expired session keeps the copy
for the same user for 7 days.

**Found and fixed on the way.**

- Returning to a page with the editor crashed the whole page ("InstantiationService has been
  disposed"): Next.js hides and re-shows a left page, while `@monaco-editor/react` reuses an editor
  it has disposed. `StEditor` now mounts a new one. **The playground had the same crash since the
  editor was built (F1)**; both have a regression test.
- A rule judged 0 times was shown as a green pass. It now says "Not triggered" in the dock and the
  report, and a passed report names it.
- The report was requested before the run had finished and got `409`.
- The page closed the live stream on the final stage, before `completed` arrived, so usage and
  history were not read again. An account limited to one run at a time could not run again until it
  reloaded. A final status now comes only from the stored run. The live spec found this; the mocked
  spec now sends events in the worker's order.
- A cancelled run listed faults as "covered" though no scenario ran. Only scenarios that ran count.
- `signInAsSeedUser` (live test fixture) reused a session cookie that an organisation switch had
  replaced, so specs failed depending on their order.
- **Text sizes were lost across the app.** `tailwind-merge` did not know the type scale and took
  `text-label-md` for a colour, so `cn()` kept only the last of a size and a colour. Most buttons
  and badges, table headers and tabs showed 13 px body text instead of the sizes in MASTER.md, and
  the smallest buttons lost their colour. `lib/utils.ts` now lists the scale, and a test fails when
  a size in `globals.css` is missing there. Screenshots from F0 to F3 show the old sizes.
- **Hydration mismatch in the header**, in production too. `GET /v1/me` could answer before a part
  of the page had hydrated, which then no longer matched the server's "loading". `useMe` now says
  "loading" until its part is hydrated. `e2e/hydration.spec.ts` checks eight pages.

**Merged with the layout fix (21 Dec).** `WorkspaceLayout` is the one from
`fix/workspace-layout-panels` (notes below), and the F4 screens sit on it:

- The run bar is its `top` slot, so buttons there can open a collapsed pane (`WorkspacePaneOpener`).
- F4's overlay sheet is kept where the three panes do not fit (about 1046 px and below). It replaces
  folding the Program pane when Runs opens. Above that width Runs opens beside the editor.
- `F6` lives in the layout (`workspace-focus.ts`) and is taken before the resize library sees it: the
  library's own `F6` jumps between separators. The old handler also looked panes up in the whole
  document, which holds a hidden copy of the page left before.
- The read-only view now covers every width below 1024 px, not only phones.
- The dock is 236 px, and 300 while a run is active or open.
- Dropped by decision (22 Dec): the Program pane as a column of group icons at 1024 px. The pane
  collapses to nothing and the "Program" button brings it back, the editor has 746 px beside it, and
  icons would hide the addresses and results the pane is for. F5 may look at it again if its longer
  spec tree needs a quick way to a group.
- Compile results are announced from outside the dock, whose content is inert while collapsed.
- The workspace has its own shortcuts sheet; it used to show the playground's.
- Found in the browser check and fixed: the run's outcome was cut off in the run bar at 1024 px, and
  the editor toolbar and the dock's bar did not fit in a centre narrower than about 640 px.

Checked in Chromium against the real API at 1440, 1280, 1200, 1100, 1024, 900 and 390 px; 1440,
1024, 900 and 390 in light and dark.

**Cross-side work** (recorded under B4): the draft table and endpoints, the full signal header in
`scenario_started`, and a typed `202` body for `POST /v1/runs`.

**Tests.** Unit and component tests for event merging, drafts, the run bar and every report outcome;
`e2e/workspace.spec.ts` against a mocked API with recorded reports; `e2e/runs.live.spec.ts` against
the real worker and sandbox pairs: golden passes after a dropped connection and the page matches the
stored report, known-bad fails naming A2, Stop cancels, another account gets not-found, two tabs
share one draft. The new CI job `runs-browser` runs it (`AIPLC_RUN_WORKER=1`).

**P4 rows with a screen (index §5).** Known-bad and golden, provenance, no false pass, tenant
isolation and replay: the live spec. Duplicate submission, limits, draft label and offline: the
mocked spec. Safety rules appear locked and have no edit control. Limits, sandbox isolation and
worker loss have no screen and stay covered by B4's suites.

### B5 compatibility (21–22 Dec)

B5 extended `run-events.v1` during F4. The reducer keeps event order across agent events.
The B5 branch integrated finished F4 from `origin/main` at `b7794dd`. The workspace now
explains when a run ends before generating a program, including in the report, evidence
dock, history and phone views. It never requests a program with an empty ID. Manual
selection uses the plant registry. Opening a `spec-bench` run shows its report without
requesting a reference plant or offering an unavailable trace.

Each new round clears old scenarios, assertions, traces and trace errors. Progress comes
from the current round. Sequence numbers and the log survive, and manual reconnects keep
their stored progress. Regression coverage includes repeated events at every reconnect
boundary for both manual and two-round runs.

## Implementation notes (2026-12-21, workspace layout fix)

Done on `fix/workspace-layout-panels`, branched from `feature/f4-run-workspace` at `ec722f7`, and
since merged into the F4 branch; what the merge changed is in the F4 notes above. Asked for by the developer while F4 is paused: layout fixes only, no F4
screen work. F4 builds its screens on top of this.

- **`WorkspaceLayout` (`apps/web/src/components/shell/workspace-layout.tsx`)** now has the §3
  shape: Program pane left, the centre column (editor over the evidence dock), Runs pane right
  at full height. Slots: `left`, `centre`, `right`, `bottom`, and `narrow` (the read-only view
  below 1024 px; without it a note says to open a larger screen). `labels` names the panes for
  buttons and separators (defaults Program, Runs, Evidence; F5 passes `right: "Agent"`).
- **Sizes** are design spec §4 in pixels (`WORKSPACE_PANE_SIZES` in `use-workspace-layout.ts`):
  side panes keep their pixel width when the window changes, the centre takes the rest (minimum
  480), the dock opens at 236 and stops at 60 % of the centre. The dock's open minimum is 120,
  which the spec did not give.
- **Collapse.** A `WorkspacePane` with `pane="left" | "right" | "bottom"` gets a collapse button
  with its shortcut in the tooltip. `Ctrl Shift 1` / `2` / `3` toggle the left pane, the dock and
  the right pane (Ctrl on macOS too, matched by key code, ignored inside dialogs; Monaco's
  default keybindings use none of them). The dock collapses to its 33 px header bar, so put a
  `WorkspacePane pane="bottom"` (or a 32 px header of the same shape) in the `bottom` slot.
  `useWorkspacePanels()` gives `collapsed`, `toggle`, `collapse`, `expand`, `labels` and `ids`
  for buttons elsewhere, such as the run bar's "Runs" button (§13.8).
- **Narrow windows.** With nothing saved, the right pane starts collapsed below 1280 px. Below
  1024 px the panes are hidden, not unmounted, if
  they were shown before, so the editor keeps its state.
- **Saved layout.** `localStorage` key `zoralogic-workspace-layout` (added to
  `KEPT_LOCAL_STORAGE_KEYS`): sizes and collapsed state, version 1, values clamped to the limits on
  read. User changes are saved; collapses the layout makes by itself are not.
- **Not changed.** The playground keeps its own panes. Keyboard and pointer resizing are the
  library's (`react-resizable-panels` 4.27).
- **Tests.** `use-workspace-layout.test.ts` (sizes, saved layout, shortcuts) and
  `workspace-layout.test.tsx` (sizes resolved by a small flex model in jsdom, collapse, focus,
  saving, narrow windows, `F6`); in a real browser, `e2e/workspace.spec.ts`. The component workbench
  (`/workbench`, "Workspace layout") shows the layout with sample panes.

---

# F5 — Describe, Confirm Spec & Agent Runs

**Status:** COMPLETE (22 Dec) · **Backend pair:** B5 · **Can start before backend:** no · **Target window:** 12–18 Feb

## Objective

The headline flow: describe a process in plain English, answer the agent's questions, confirm the
I/O specification, and watch the agent generate, verify and repair the program.

## Scope

- Describe panel: conversation with streamed replies; clarifying questions as answerable items.
- Spec review: inputs, outputs (tags, addresses, descriptions), timers, sequence steps,
  interlocks, assumptions; inline editing; validation errors; confirm locks a version.
- Plant choice: reference plant (level 3) or none (level 1), with the level explained.
- Agent run view: rounds list (program version, compile result, failing assertions), diff between
  rounds, live tool activity, final explanation; outcome with verification level.
- Usage and budget display; clear message when a run stops on budget or round cap.
- The right pane becomes the Agent pane. **Run history moves behind the Agent pane header's "Run
  history" button** (a view switch inside the right pane, as the workspace mockup shows; decided
  18 Dec at the start of F4). The run bar F4 built stays; the workflow stages are added on its
  left and its main action stays at the right end.
- Landing page: remove the "Coming soon" labels listed for F5 in design spec §12.2 (done 23 Dec, on
  the F6 branch).

## References

[Interface design §3, §5.1, §5.6, §5.7](../design/spec.md) (approved) · `io-spec.v1`, `agent.v1` (B5) · [ADR-0008](../adr/0008-verification-levels-for-general-processes.md) · [`ai-plc-ui`](../../.claude/skills/ai-plc-ui/SKILL.md)

## Backend dependencies

**Consumes `io-spec.v1`, `agent.v1`** and agent events in `run-events.v1` from B5.

## Screens, routes and components

| Route / component         | Purpose                                            |
| ------------------------- | -------------------------------------------------- |
| `/projects/[id]` (Describe tab) | Conversation and spec review                 |
| `<SpecConversation>`      | Streamed replies, questions, answers               |
| `<SpecEditor>`            | Structured spec tables with validation             |
| `<AgentRounds>`           | Rounds, diffs, failing checks                      |
| `<ProgramExplanation>`    | Plain-English explanation                          |

## State management and data fetching

Streamed reply consumed with fetch streaming; draft spec edits debounced to `PATCH`; confirmed
versions read-only.

## API calls

`POST /v1/projects/{id}/spec/messages` (stream) · `GET/PATCH /v1/projects/{id}/spec` ·
`POST /v1/projects/{id}/spec/confirm` · `POST /v1/runs` (agent) · `GET /v1/runs/{id}/rounds` ·
`GET /v1/runs/{id}/explanation`

## Live-run and real-time considerations

Streaming interruption resumes or offers retry without losing the conversation; agent runs reuse
F4's live view.

## Accessibility and `ai-plc-ui` checks

Streamed text announced politely; spec tables keyboard-editable; diffs readable without colour
(added/removed markers).

## Testing requirements

| Level     | Requirement                                                                    |
| --------- | ------------------------------------------------------------------------------ |
| Component | Spec editor validation; rounds with pass, fail, round-cap, budget outcomes     |
| E2E       | With the API's fake-model mode: describe tank → answer → confirm → run passes; budget-stop path |

## Integration dependencies

B5 fake-model mode available in the dev and CI API.

## Definition of Done

1. [x] Conversation, questions and streamed replies work.
2. [x] Spec review, edit and confirm work; confirmed versions are read-only.
3. [x] Agent runs show rounds, diffs, explanation and verification level.
4. [x] Budget and round-cap outcomes are clear.
5. [x] Index §5 P5 rows verified from the UI where they have a UI surface.
6. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P5 integration-complete; success criterion 1 (under two minutes for a reference task) timed.

## Deferred items

- Voice input; uploading process documents (candidates).
- Editing scripted scenarios by hand; today the agent changes them (candidate).
- An explanation per round, and comparing any two rounds (candidates; both need contract changes).
- Not built because no contract has them: "check" gates on assumptions, open-point decisions, queued
  messages, attachments and the Tag button of the mockup.

## Implementation notes (22 Dec)

**Built** (`apps/web/src/components/agent/`, [design spec §14](../design/spec.md)): the Agent pane
with the conversation, open questions, spec block, rounds and composer; the Spec | Program centre with
an in-place `SpecEditor`; the three-stage `StageBar`; the plant select with "No plant"; agent runs
through F4's run bar, live view, dock and report; the AI budget; read-only phone views.

**Decisions** (developer, 22 Dec):

- The plant is chosen first and the server pins its I/O and interlocks into the spec.
- F5 delivered three stages. F9 added Review & approve and Deploy.
- Program is never locked. A project without a program opens on Spec, with one on Program.

**Deviations:**

- F5 started while B5 was `IN PROGRESS`: only its paid live-provider tank test is open, and the
  developer allowed work that uses fixtures to go on.
- With a plant, the run is judged on the plant's own checks, not the spec's. The spec says so beside
  its checks before it is confirmed.

**Backend work in this phase** (recorded under B5 too): `plant_id` on messages and drafts, typed
rounds with rule texts, timestamps on messages and versions, the level 1 bench as a plant document,
and a scripted model that follows the plant, can fail its first round and is charged.

**P5 rows of index §5 checked from the browser:**

| Row | Where |
| --- | --- |
| Agent cannot declare success | Only the run's verdict says "Passed": `agent-rounds.test.tsx`, and the round cap in `agent.spec.ts` |
| Round cap | `agent.spec.ts` (mocked API); the real loop is covered by B5's tests |
| Budget cap | `agent.live.spec.ts`: the real ledger stops a repair before its next call |
| Spec pinning | `agent.live.spec.ts`: the draft is edited during the run, v1 is unchanged |
| Safety rules, prompt injection | `agent.live.spec.ts`: a description asking to drop the rules still fails round 1 on the emergency stop |
| Draft label | Report, explanation and rounds |

**Tests run:** `make check` (640 Python and 790 web tests); 89 mocked browser tests, 17 of them new in
`agent.spec.ts`; both scripted agent cases against the Docker sandbox. Against the real API, run
worker and sandbox with the scripted model: `agent.live.spec.ts` (tank at level 3, a repair at level
1, a budget stop) and F4's `runs.live.spec.ts`. The `runs-browser` CI job now runs both files.

**Success criterion 1** (under two minutes for a reference task): the tank flow took 100 s from the
first message to "Passed", with the scripted model. That is the platform's share only. The criterion
is not claimed as met: it needs a real model's reply times (B5's deferred test) and the ladder view
(F6).

**Known gaps:** no real model has been used through this interface. Visual checks were at 1440, 1024
and 390 px in Chromium, light and dark at 1440. No screen reader was used. A run worker removes
sandbox containers it does not know, so stop `make worker` before running the Docker integration tests.

---

# F6 — Ladder Diagram View

**Status:** COMPLETE (22 Dec) · **Backend pair:** B6 · **Can start before backend:** renderer with schema fixtures · **Target window:** 20–25 Feb

## Objective

Render generated programs as IEC 61131-3 ladder diagrams that engineers recognise, cross-linked to
the Structured Text and alive during playback.

## Scope

- `<LadderDiagram>` SVG renderer from `ladder.v1`: rails, rungs, contacts, coils, function blocks
  with pins and presets, ST blocks, rung numbers and comments, tag names and addresses.
- Cross-highlighting: select a rung or element ↔ matching ST lines.
- Live power flow during playback and live runs (energised colour plus thicker stroke).
- Keyboard navigation between elements; zoom; fit to width.
- Light editing: toggle NO/NC, change a preset, edit a comment → compile preview → save as a new
  version (re-verification required).
- Landing page: remove the "Coming soon" labels listed for F6 in design spec §12.2.

## References

[`ai-plc-ui` §5.2](../../.claude/skills/ai-plc-ui/SKILL.md) · `ladder.v1` (B6)

## Backend dependencies

**Consumes `ladder.v1`** from B6.

## Screens, routes and components

| Route / component     | Purpose                                         |
| --------------------- | ----------------------------------------------- |
| Workspace Ladder tab  | Ladder view alongside the ST editor             |
| `<LadderDiagram>`     | Renderer with selection and power flow          |
| `<LadderEditPanel>`   | Light editing with compile preview              |

## State management and data fetching

Ladder model via TanStack Query; selection shared between ladder and editor through a small
workspace store.

## API calls

`GET /v1/programs/{id}/ladder` · `POST /v1/ladder/validate` · `POST /v1/ladder/compile` ·
`POST /v1/projects/{id}/programs` (`source_kind: ladder`)

## Live-run and real-time considerations

Power flow driven by the same trace cursor as the plant view; memoised rungs keep playback smooth.

## Accessibility and `ai-plc-ui` checks

Text equivalent: rung list with conditions in words; arrow-key navigation; energised state not
colour-only.

## Testing requirements

| Level       | Requirement                                                   |
| ----------- | ------------------------------------------------------------- |
| Component   | Each element type renders; nesting cases; selection mapping   |
| Visual      | Snapshot of each reference program's ladder                   |
| E2E         | Open generated program, select rung, ST highlights; edit a preset, save, re-run |

## Integration dependencies

B6 generated ladder models in seed data.

### From B6 (22 Dec), read before starting

- **Decision needed at the start of F6: power flow through internal bits.** Traces record the plant's
  I/O only, not step bits, `T1.Q` or counter values, so the live state of many rungs cannot be read from
  a trace. Options to weigh: record the internal values in the trace (`trace.v1` change, driver and
  size), or evaluate the ladder in the browser from the recorded I/O (approximate between samples).
- The exact evaluation rules are in [ladder-model.md](../specs/ladder-model.md), with shared test vectors
  in `schemas/examples/ladder-vectors/`.
- `GET /v1/programs/{id}/ladder` returns the model and the source map (rung to ST lines) for
  cross-highlighting. For an ST program `ladder` is null: show the ST.
- `POST /v1/ladder/validate` and `/compile` need a session and are rate-limited; problems name the rung
  and path. Saving an edited ladder uses `source_kind: "ladder"`.
- `make seed` creates the project "Ladder examples" with three ladder programs.
- B6 already added the activity words "Writing the ladder".

## Definition of Done

1. [x] Every element in the ladder schema renders correctly.
2. [x] Cross-highlighting and power flow work.
3. [x] Light editing creates a new version and requires re-verification.
4. [x] Printable at A4 landscape (used by F8).
5. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P6 integration expectation passes.

## Deferred items

- Full ladder editing (drag-and-drop rungs) — candidate after the FYP.
- A "new ladder" button. Ladder programs come from the agent or the API only (candidate).
- Showing pulses shorter than the 50 ms between reads (candidate; it needs a trigger in the runtime).

## Implementation notes (22 Dec, `feature/f6-ladder-view`)

**Built** ([design spec §15](../design/spec.md)):

- `apps/web/src/components/ladder/`: `<LadderDiagram>` (layout, power, symbols, words, print sheet),
  the ST strip and `<LadderEditPanel>`. A ladder program opens on **Ladder**, `Alt Shift 4`.
- One selection for the ladder, the strip and the ST view. The strip collapses and remembers it.
- Power flow in three states. "Not recorded" is dashed and named, never drawn as off.
- Edits stay in the tab until **Save version** or **Run**, which saves first. The new version says "Not
  verified". The ladder and the ST cannot both have edits.

**Decisions** (developer, 22 Dec):

- Internal values are recorded from the runtime for display only
  ([ADR-0019](../adr/0019-record-internal-values-for-display.md),
  [`internal-values.v1`](../specs/internal-values.md)), after a [spike](../spikes/f6-internal-values.md)
  that met limits set beforehand. They are never calculated in the browser.
- The ladder sits above a collapsible ST strip. Editing the ST of a ladder program says that the result has
  no ladder view, and the notice goes away when the text is the same again.

**Fixed on the way:** Run always saved the text again, so an unchanged older ladder program would have
become an ST version. Unchanged text now runs its own version, for ST programs too. "Show in ST" and a
click on a problem did nothing while the editor was still loading; the position is now kept until it is
ready.

**CI job with real runs** (`runs-browser`): it now runs `ladder.live.spec.ts` too, and the agent's repair
test follows the ladder view that a generated program opens on. The job's failing budget was fixed on
`main` (backend roadmap, B6, "Fixed after the merge").

**Tests:** unit and component tests for layout, power (against the shared `power-flow.json` vectors), words,
edits and the values log; `ladder.spec.ts` (mocked) and `ladder.live.spec.ts` (real API, worker and
sandbox); `test_ladder_values.py` on the real sandbox.

**Backend work in this phase** (recorded under B2, B4 and B6 too): the driver's recorder, the runtime's
debug reader, `run_internal_values`, one endpoint and one live event.

**Known gaps:**

- A change that lasts under 50 ms may not show. In the motor's `feedback-lost` scenario the timer's `Q` is on
  for one scan, so usually only its elapsed time and the latched fault are seen.
- Runs from before this phase show their I/O only.
- No screen reader was used. Checked in Chromium at 1440 and 1024 px, light and dark at 1440, and as an
  A4 landscape PDF.
- Recording was measured in the cloud container, not on the laptop.

---

# F7 — Reports, Benchmark View & Demo Readiness

**Status:** PARTIAL (item 3 open) · **Backend pair:** B7 · **Can start before backend:** no · **Target window:** 25–28 Feb

## Objective

Make the proposal-seminar demonstration reliable and convincing: the wastewater flow end to end,
shareable reports and the first benchmark results.

## Scope

- `/reports/[run]`: read-only report page for organisation members, with plant, trace, ladder, ST and
  assertions. It prints cleanly from the browser.
- `/benchmark`: benchmark v0 summary (agent versus baseline), per-task table, methodology notes.
- Wastewater plant symbols (settling tank, filter column, air pump, turbidity probe).
- Demo readiness: seeded demo project, demo script in `docs/guides/demo.md`, offline-safe assets
  (no CDN calls), recorded backup video checklist.

## References

`plants.v1` (wastewater), `benchmark.v1` (B7)

## Backend dependencies

**Consumes `plants.v1` (wastewater) and `benchmark.v1`** from B7.

## Screens, routes and components

| Route / component  | Purpose                              |
| ------------------ | ------------------------------------ |
| `/reports/[run]`   | Report for organisation members      |
| `/benchmark`       | Benchmark results                    |
| New plant symbols  | Wastewater components                |

## State management and data fetching

Standard queries; benchmark summaries cached.

## API calls

`GET /v1/runs/{id}/report` · `GET /v1/benchmark/summaries` · `GET /v1/benchmark/summaries/{id}`

## Live-run and real-time considerations

The demo must run on the laptop with only the AI API online; every view degrades gracefully if
the network drops.

## Accessibility and `ai-plc-ui` checks

Charts have data tables; report printable as text.

## Testing requirements

| Level | Requirement                                                                      |
| ----- | -------------------------------------------------------------------------------- |
| E2E   | Full wastewater flow: describe → confirm → agent run passes → report → benchmark page |
| Manual | Demo rehearsal following the script, timed                                      |

## Integration dependencies

B7 benchmark summary published.

## Definition of Done

1. [x] Report page and benchmark page complete with all states.
2. [x] Wastewater plant renders and animates.
3. [ ] Demo script written and rehearsed; backup video recorded.
       **Open:** the script is written and was rehearsed on the real stack in a cloud container. The timed rehearsal on
       the presentation laptop and the backup video are the developer's.
4. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P7 integration-complete; **ready for the proposal seminar.**

## Deferred items

- Public share links: a Candidate in [B12](./backend-roadmap.md) with its conditions. PDF export is F8.

## Prepared by B7 (23 Dec 2026)

Work on the web app that B7 needed for a correct result, and what it leaves to this phase.

- **Done in B7.** Plain symbols for the settling tank, air pump and turbidity probe, and a wastewater diagram;
  normally closed operator inputs in the plant view, the trace, the I/O table and the spec editor; a scenario's
  starting conditions in the Scenarios tab and the verification report (`initial` in the report contract); a
  headline for a run that ended `no_usable_program`; `design/spec.md` §11.4 and §11.6 updated.
- **`/benchmark` needs an empty state.** The list of summaries stays empty until a paid benchmark run has been
  published (B7 item 4). Every rate comes with its counts, and `descriptive_only` marks a single repeat: show
  both. The held-out rate is the headline; the visible rate stands beside it, never instead of it.
- **The filter column is not in the plant.** It has no I/O and no effect on the simulation, so the diagram leaves
  it out. This phase draws it, or drops it from its scope. **Done:** drawn as a passive item.
- **Text in the plant view is small** on the wastewater diagram, most of all in the workspace's evidence dock.
  Consider a larger or expandable plant panel. **Done:** Enlarge.
- **Two wordings for one idea:** the I/O table says "E-stop, active low" and "operator, normally closed". Choose one.
  **Done:** "normally closed" everywhere.
- The catalogue shows a scenario's description as hover text without its starting conditions. **Done:** shown as text.

## Implementation notes (23 Dec, `feature/f7-reports-benchmark-demo`)

**Built** ([design spec §16](../design/spec.md)):

- **`/reports/[run]`** for organisation members: verdict, checks, plant and trace, ladder, Structured Text and provenance.
  A signed-out member goes to sign-in and back to the report. Anyone outside the organisation gets the same page as for
  a run that does not exist. Prints from the browser: portrait report, landscape ladder, the draft label on every page.
- **`/benchmark`** with its empty state. With a result: the held-out rate first with its counts, the visible rate beside
  it, stages, tasks gained and lost, dropped tasks, cost, and a table for every chart. Sample numbers exist only in tests.
- **"Scripted model"** on the run, runs list, versions, report and printout, from what was stored when the run was created.
- **Plant drawing:** the filter column as a passive symbol, **Enlarge**, one wording for normally closed inputs, and
  scenario starts in the catalogue.
- **Demonstration:** a seeded wastewater project (golden passes; the known-bad program fails A15) and the
  [demonstration guide](../guides/demo.md) with the script, permitted claims, fallbacks and the video checklist.

**Decisions** (developer, 23 Dec):

- Report links are for organisation members. Public share links are a Candidate in B12.
- The demonstration opens with real verification of hand-written programs. The agent run comes second and is called scripted.
- The benchmark page stays empty until a paid result is published.
- The filter column is drawn and never simulated; the validator refuses a passive item with a tag, state or component.

**Backend work in this phase** (recorded under B7 too): `scripted` on runs, reports and program versions (migration
`0010`), passive diagram items, `initial` on catalogue scenarios, sandbox image `0.6.0`, and the AI ceiling fix.

**Older plant versions.** A run or report made with another plant version opens unchanged and says that the drawing is the
current one. Tested on both sides.

**Tests:** `report.spec.ts` and `benchmark.spec.ts` (mocked, all states, print, phone), `demo.live.spec.ts` (the whole
wastewater flow on real containers, on its own CI machine, and that no page asks another host), and unit tests.

**Rehearsal** (cloud container, scripted model): the golden and the known-bad wastewater program took 3 min 13 s
and 3 min 14 s, the two agent rounds 6 min 31 s from start to verified. No page asked another host. It found and fixed:

- An older sandbox image refused the new plant file, so the image has a new version.
- A free scripted call fixed the global AI limit at zero, so a later real model would have been refused.
- **Opening a finished wastewater agent run froze the page for more than ten seconds.** Its 1,995 stored events were
  replayed with one render of the workspace each. Events are still applied one by one, and the page now redraws at most
  every 50 ms ([design spec §13.10](../design/spec.md)). This was there before F7; shorter runs hid it.
- The seed password is read from the shell, not from `.env`; the guide says so.

**Open before the proposal seminar:**

- Item 3: rehearse on the presentation laptop with a clock, and record the backup video.
- The live model check (B5 item 5, B6 item 5), then a rehearsal with the real model.
- The paid benchmark run (B7 item 4).

**Accessibility:** axe (WCAG 2.1 A and AA) finds nothing on the plant page, in light and dark. On the report it found that
the trace's list of signals could not be scrolled with the keyboard; it can now.

**Known gaps and candidates:**

- No screen reader was used; checked in Chromium only. The laptop's offline check is part of the open rehearsal.
- **Candidate:** the organisation and account menus in the header have accessible names that do not contain their visible
  text (WCAG 2.5.3, from F3).

### Follow-up from B11 (26 Dec 2026)

The benchmark table now labels task difficulty explicitly, separate from the verification
method. The methodology no longer assumes ten tasks or a fixed effect for one task. The
published-summary fixture includes the new fields. All ten benchmark browser checks passed
in Chromium, including light and dark layouts and the empty and failed states. The dashboard
and charts remain part of F11.

---

# F8 — Export & Printable Reports

**Status:** COMPLETE (23 Dec 2026) · **Backend pair:** B8 · **Can start before backend:** print styles yes · **Target window:** March

## Objective

Let users take verified programs and reports out of the product in standard formats.

## Scope

- Export menu: `.st`, PLCopen XML, with the program's verification status shown before download
  (`GET /v1/programs/{id}/exports`). A format that is not available is not offered, and its reason is shown.
- Both formats are Structured Text. The menu never suggests that the ladder itself is exported (decided 23 Dec 2026).
- Print styles for the report and ladder diagram (A4, black on white, page breaks between
  sections).
- Landing page: remove the "Coming soon" labels listed for F8 in design spec §12.2.

## References

`export.v1` (B8)

## Backend dependencies

**Consumes `export.v1`** from B8.

## Screens, routes and components

| Component       | Purpose                       |
| --------------- | ----------------------------- |
| `<ExportMenu>`  | Format choice and download    |
| Print stylesheet | Report and ladder printing   |

## State management and data fetching

Downloads via authenticated fetch and object URLs.

## API calls

`GET /v1/programs/{id}/exports` · `GET /v1/programs/{id}/export?format=st|plcopen-xml`

## Live-run and real-time considerations

None.

## Accessibility and `ai-plc-ui` checks

Export menu keyboard-accessible; printed output readable in greyscale.

## Testing requirements

| Level | Requirement                                              |
| ----- | -------------------------------------------------------- |
| E2E   | Download both formats; file names and contents correct   |
| Visual | Print preview snapshots                                 |

## Integration dependencies

B8 exports.

## Definition of Done

1. [x] Both exports downloadable with status shown.
2. [x] Report and ladder print cleanly.
3. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P8 integration expectation passes. *Open:* both files leave the product; that CODESYS imports the XML is B8 item 3
  ([checklist](../evaluation/codesys-import.md)).

## Deferred items

- Server-side PDF generation (not needed while browser printing suffices).

## Implementation notes

### From B8 (23 Dec 2026), before F8 starts

- `export.v1` is published and in the generated client. Read `GET /v1/programs/{id}/exports` first: it has the verification
  status and sentence, `written_as`, `scripted`, `draft_label`, and per format the file name and, when it is not available, the reasons with
  line numbers. The files say the same, from the same code.
- A failed or unverified program can still be downloaded. The menu shows its status first.
- The XML has no I/O addresses, so the menu should say that every point must be linked in the other tool.
- CODESYS import is not confirmed yet (B8 item 3). Until its log says it passed, no text may claim that the files import into CODESYS.

### F8 (23 Dec 2026, `feature/f8-export-print`)

**Built** ([design spec §17](../design/spec.md)):

- **`<ExportMenu>`** is a button with a dialog, not a menu, because the status, notes and reasons must be read before a download. It is
  on a read-only version, the run page, the report (also on a phone) and, for the saved version, in "More editor actions". A draft with
  changes that are not saved cannot be exported. The dialog reads the status again at every opening.
- **Print:** the ladder printed alone has the draft label and page number on every page; Structured Text starts on a new page; a
  scenario and the provenance stay whole. Checked page by page on real runs: motor and wastewater, passed and failed, and the four
  ladder examples.
- **Landing page:** PLCopen XML and export are available. "CODESYS import" stays "Coming soon" until B8 item 3 passes; §12.2 is corrected.
- **No backend change.**

**Decisions**

- Print tests read the PDF page by page (size, words, breaks) with the new development dependency `pdfjs-dist`. Pictures differ between
  machines, so the print previews are in [`docs/design/screenshots/`](../design/screenshots/) to be looked at, not compared in CI.

**Tests:** the dialog's states as component tests; both downloads by name and content from each place, the keyboard, focus, 1440, 1024 and
390 px in both themes in the browser; print by PDF page. Live, on real containers: a passed motor program and a ladder program are run
and exported, the files say PASSED and the `.st` file's program is the saved text by hash. axe finds nothing in the dialog in either theme.

**Candidate**

- *Line ends.* On Windows the editor saves a program with CRLF, on other systems with LF. The same program then has another hash, and an
  exported `.st` file has LF in its header and CRLF in the program. The file is still exactly the saved text. One line end for all would be
  set where the editor creates its text model.
- *Two "latest" runs.* The ladder's toolbar and printout show a version's newest run, also a cancelled one. An export shows the newest
  run that passed or failed. The dialog names its run, so the difference can be explained.

---

# F9 — Deploy & On-site Approval

**Status:** PARTIAL (25 Dec 2026, item 3 awaits the physical rig) · **Backend pair:** B9 · **Can start before backend:** no · **Target window:** March–April

## Objective

Deploy verified programs to the rig deliberately and safely, with the approval and audit visible.

## Scope

- `/targets`: registered targets with live status (runtime, I/O board link).
- Deploy request from a passed run; compatibility check result shown.
- On-site approval dialog per `ai-plc-ui` §5.6: program name, version hash, verification result,
  target, typed confirmation; never the default focus; only available on the site instance.
- `/deployments`: status, stop, history, audit trail.
- Landing page: remove the "Coming soon" labels listed for F9 in design spec §12.2.

## References

[`ai-plc-ui` §5.6](../../.claude/skills/ai-plc-ui/SKILL.md) · `deploy.v1` (B9) · [ADR-0009](../adr/0009-deploy-through-runtime-adapter.md)

## Backend dependencies

**Consumes `deploy.v1`** from B9.

## Screens, routes and components

| Route / component        | Purpose                                 |
| ------------------------ | --------------------------------------- |
| `/targets`               | Targets and status                      |
| `/deployments`           | Deployments, stop, audit                |
| `<DeployApprovalDialog>` | Typed confirmation on site              |

## State management and data fetching

Target status polled at a modest interval; deployment status via queries.

## API calls

`GET /v1/site` · `GET/POST /v1/targets` · `POST /v1/targets/{id}/versions` ·
`GET /v1/targets/{id}/status` · `GET/POST /v1/deployments` · `POST /v1/deployments/{id}/approval-token` ·
`POST /v1/deployments/{id}/approve` · `POST /v1/deployments/{id}/stop` ·
`GET /v1/deployments/{id}` · `GET /v1/audit`

## Live-run and real-time considerations

Target offline or I/O board disconnected is shown prominently; stop is always reachable.

## Accessibility and `ai-plc-ui` checks

Hardware-affecting actions are never the default focus; confirmation errors explained.

## Testing requirements

| Level  | Requirement                                                                 |
| ------ | --------------------------------------------------------------------------- |
| E2E    | Deploy to a simulated site target; unverified program has no deploy action; off-site approval refused message |
| Manual | On the rig: deploy, run, stop, E-stop, logged with the bench checklist      |

## Integration dependencies

B9 and the rig (H2–H4).

## Definition of Done

1. [x] Targets, deployments and audit screens complete.
2. [x] Approval dialog follows §5.6 and works only on site.
3. [ ] Verified wastewater program deployed to the rig from the UI.
4. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P9 integration-complete.

## Deferred items

- Remote deployment for users' own controllers (ADR-0009).
- The shared header still has the label mismatch recorded under F7. The automated check
  flagged the organisation switcher and avatar. The approval dialog had no findings.

## Implementation notes (2026-12-25)

- F9 uses the existing [deploy.v1](../specs/deploy-protocol.md) endpoints. On-site owners and
  administrators can register or version a target profile. Runtime, program, board and last
  reading are shown separately. Incomplete physical wiring blocks a request.
- Review & approve starts from a saved, eligible run. The site checks compatibility before
  creating a request. Approval needs recent MFA, an on-site review, presence confirmation
  and the exact name and version. Cancel takes focus. Changed or expired reviews need a new token.
- The deployment log and audit show self-approval and replacements. Members can stop from
  any screen size, even off site. An unconfirmed stop shows emergency instructions after ten seconds.
- Browser checks covered light and dark themes, keyboard focus, 1440, 1024 and 390 px,
  ineligible runs, compatibility errors, MFA, off-site refusal, expiry, loss of signal and stop.
  The [simulated site test](../guides/simulated-deployment.md) used the short motor fixture,
  real verification, site approval, OpenPLC, a simulated board, stop and audit.
- The production build, lint, types, contracts, 945 web unit tests and 172 browser tests
  passed. The live simulated site test passed separately. In the full
  `make check`, 1,762 Python tests passed and one simulator timing assertion failed.
  The `open` case of `test_reading_internal_values_never_changes_the_run` recorded one late
  step during a successful scenario. It passed alone. The same timing assertion was
  intermittent on the base branch. F9 leaves the simulator and its threshold unchanged.
- **Open item 3 and P9.** The physical rig and pin assignments are pending (B9 items 4 and 5).
  Complete the [serial test](../guides/rig-serial-test.md) and
  [bench checklist](../evaluation/rig-bench-checklist.md), including deployment of a verified
  wastewater program through the UI, stop, hardwired emergency stop and audit evidence.

## Handover from B9 (2026-12-23)

**Read first:** [`deploy-protocol.md`](../specs/deploy-protocol.md), sections 3 to 6 and 9.

- **Development setup.** `uv run aiplc-sim board --plant wastewater-rig` is a rig without hardware. Set the site values in `.env`,
  start `compose.rig.yaml` and `make site-worker`, and run the web app with `pnpm --filter @aiplc/web dev:site`. **With plain
  `next dev` every approval answers `403 off_site`.** `GET /v1/site` says whether this browser is at the rig.
- **Approval needs a code.** `403 mfa_required`: ask for a TOTP or recovery code, then go on. `403 mfa_setup_required`: explain
  why, link to the setup page, and return to the approval. An expired proof answers the first again.
- **Say it plainly when requester and approver are the same person** (`same_person`), on the approval, on the deployment and
  in its history. Name the program that will be stopped (`replaces`).
- **Stop never asks** for a code, a password or a typed text, and works from anywhere. When it is not confirmed within 10 s, say
  so and tell the reader to use the emergency stop.
- A silent site worker leaves the rig state uncertain. A board with no signal can indicate a lost link,
  a latched board or open normally closed inputs ([deploy.v1 §5](../specs/deploy-protocol.md#5-target-status)).
- **Stopping a rig also withdraws** an approved replacement that has not started.
- **A program that passed only `wastewater-sbr` cannot be requested.** Say that it needs a run with the rig's times.
- **Resolved in F9.** Approval applies to one deployment. The draft label stays.

Built already in B9, on the web side: named times in the ladder view and its edit panel, the rig plant in the plant list
(not offered to the agent), the estimated time left in the run bar, and the code dialog for security settings.

---

# F10 — Plant Composer Review

**Status:** COMPLETE · **Backend pair:** B10 · **Can start before backend:** no · **Target window:** April

## Objective

Let users review and confirm the plant the agent proposes for an unmodelled process, so level-2
verification rests on a plant they agreed to.

## Scope

- Proposed plant view: components, parameters, I/O bindings, assertions (safety rules shown as
  fixed and locked).
- Edit parameters within allowed bounds; confirm locks a version.
- Verification level shown and explained on runs and reports.

## References

`plant-composer.v1` (B10) · [ADR-0008](../adr/0008-verification-levels-for-general-processes.md)

## Backend dependencies

**Consumes [`plant-composer.v1`](../specs/plant-composer.md)** from B10.

**B10 integration notes (2026-12-25).** The existing workspace and reports fetch the locked
plant by specification version and plant ID. Reports include the shared misunderstanding
limit and exports identify level 2. F10 adds proposal review, editing and confirmation.

## Screens, routes and components

| Component            | Purpose                                     |
| -------------------- | ------------------------------------------- |
| `<PlantProposal>`    | Composed plant with `<PlantView>` preview   |
| `<PlantParameters>`  | Bounded parameter editing                   |

## State management and data fetching

Draft plant via queries; edits debounced to `PATCH`.

## API calls

`GET /v1/plant-components` · `POST /v1/projects/{id}/plant/propose` ·
`GET/PATCH /v1/projects/{id}/plant` · `POST /v1/projects/{id}/plant/confirm`

## Live-run and real-time considerations

Proposal is a short job; progress and failure shown.

## Accessibility and `ai-plc-ui` checks

Locked safety rules clearly marked with icon and text.

## Testing requirements

| Level | Requirement                                                         |
| ----- | ------------------------------------------------------------------- |
| E2E   | Conveyor description → proposal → confirm → level-2 run passes       |

## Integration dependencies

B10.

## Definition of Done

1. [x] Proposal review, bounded editing and confirmation work.
2. [x] Level shown on runs and reports.
3. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P10 integration expectation passes.

## Deferred items

- Free-form plant drawing.

## Implementation notes (2026-12-26)

- **Compose a plant** is a distinct choice in the workspace. **No plant** keeps scripted level 1
  and reference plants keep level 3. The workspace remembers the choice per project in this
  browser. The confirmed spec still has no reference plant. Confirming it requests a proposal,
  and an existing confirmed specification can be reused.
- The Spec pane shows the exact specification, signal paths from component bindings, I/O
  addresses, parameters, assertions, locked safety rules, scenarios and faults. The same view
  shows recorded values and faults on runs. Narrow screens support read-only review.
- Edits use the catalogue bounds and save after 800 ms, one revision at a time. A changed
  revision requires an explicit reload. **Confirm and verify** saves any pending edit, checks
  the returned version and starts one agent run. A refused start can reuse the locked model.
  Reports remain pinned to the original model. Level 2 cannot authorize deployment.
- Unit, component and browser tests cover validation, stale revisions, refusal and retry,
  keyboard operation, both themes, reduced motion, narrow screens and live trace updates.
  The P10 browser test used the scripted provider with the real API, workers, compiler and
  OpenPLC. The edited conveyor survived a reload and passed normal, emergency-stop and
  feedback-fault scenarios. A new proposal left the earlier report unchanged.
- The web suite passed (957 tests, two skipped), as did the browser suite (179 passed,
  25 environment-dependent skips) and the separate live P10 test. The production build,
  lint, type checks and both contract checks passed. In `make check`, 1,777 Python tests
  passed and 11 skipped. Two simulator cases missed the zero-late-step assertion described
  in B10. All 27 driver tests passed together on one CPU with the assertions unchanged.
- B10 supplied all required endpoints. No backend or contract change was needed. Free-form
  drawing stays deferred.

---

# F11 — Evaluation Dashboard

**Status:** PARTIAL · **Backend pair:** B11 · **Can start before backend:** layout only · **Target window:** May

**Early start approved (26 Dec 2026).** Build the full dashboard and exports against the published
contract while B11 is partial. P11 still needs the reviewed results of both providers.

## Objective

Present the evaluation clearly for the report, the seminars and public posts.

## Scope

- Extend `/benchmark`: configuration comparison (provider, model, loop versus baseline),
  distributions (rounds, time, cost), fault-case results, failure taxonomy, per-task drill-down.
- Export figures as SVG and data as CSV for the report.

## References

`benchmark.v1` extended (B11) · `ai-plc-ui` colour and chart rules (§3, §7)

## Backend dependencies

**Consumes the extended `benchmark.v1`** from B11.

## Screens, routes and components

| Component              | Purpose                          |
| ---------------------- | -------------------------------- |
| `<ComparisonChart>`    | Pass rates with intervals        |
| `<DistributionChart>`  | Rounds, time, cost               |
| `<TaskTable>`          | Drill-down                       |

## State management and data fetching

Cache the list for five minutes. Published summaries and ordered comparisons are immutable.

## API calls

Use the published summary list, summary detail and `GET /v1/benchmark/comparisons`.
Pass the two publication IDs in order. The difference is right minus left.

## Live-run and real-time considerations

None.

## Accessibility and `ai-plc-ui` checks

Every chart has a data table; no colour-only encoding.

## Testing requirements

| Level     | Requirement                                          |
| --------- | ---------------------------------------------------- |
| Unit      | Chart data transforms                                |
| Component | Charts with fixture results; empty and error states  |

## Integration dependencies

B11 results published.

## Definition of Done

1. [x] Comparison, distributions and drill-down complete.
2. [x] Figures export for the report.
3. [x] `ai-plc-ui` checklist passes.

## Exit criteria

- P11 integration expectation passes.

## Deferred items

- Public benchmark page outside the app (candidate).

## Implementation notes (26 Dec 2026)

**Partial by agreement.** The three dashboard items are complete. The developer approved going
beyond layout before B11 publication because the API and generated types were available.
The [dashboard](../design/spec.md#19-f11--evaluation-dashboard) uses the existing contract.
No backend changes, paid calls, sample publications or default model decision were needed.

- The headline compares the repaired ladder with the first answer on held-out scenarios.
  A second publication adds a separate comparison restricted to common scored repeats.
  Summaries without statistics still show their recorded results.
- Charts have equivalent tables, neutral marks, counts and units. Inspect the visible and
  held-out fault cases, failure counts, gains and losses, then expand a task for its repeats.
  Each figure downloads as SVG. The task CSV follows the CLI format and the matched CSV
  gives both configurations, differences, intervals and sample sizes.
- Checked nine focused unit and component tests and 22 Chromium tests, including keyboard
  controls, light and dark themes at 1440, 1024 and 390 px, offline use and downloads.
  Axe found no violations in the paired dashboard's main region in either theme.
  A signed-in browser against the local API verified the unpublished empty state.
- Compared both fixture summaries with the B11 statistics and CSV generator. All 44 stage
  rows agreed by value, as did the matched estimates and confidence bounds. These fixtures
  test presentation and export only.
- All 26 benchmark API cases passed. The full `make check` stopped after 2,054 Python
  passes when the simulator's hanging internal read case recorded one late step. All eight
  variants passed unchanged in isolation. Two firmware tests skipped without the AVR tools.
  The remaining checks passed separately, including 963 web tests, two live API checks
  and both contract checks. Lint, formatting and type checks passed.

**P11 remains open.** After B11 publishes both reviewed provider summaries with at least three
repeats per task, select them in report order. Check the full and matched counts, estimates,
intervals, distributions, exclusions and downloads against the regenerated report and data.
Record that check before closing P11. B13 may start in the meantime.

---

# F12 — Beta Readiness

**Status:** PARTIAL · **Backend pair:** B12 · **Can start before backend:** accessibility and performance work yes · **Target window:** May onward, after F13

**Implementation notes (2026-12-28).** [Local evidence and reproduction](../evaluation/f12-local.md).
Projects has a three-step tour with a browser-local skip and replay preference. Settings keeps
usage and limits and adds policy history, personal export and deletion. Administrators can
schedule deletion on customer detail. The public texts come from the dated repository drafts.
The API now checks acceptance on product and staff actions and live subscriptions. Production
startup requires a separately approved pair with new dates. See the [account contract](../specs/account-data.md).

The web build defers charts, retains on-demand editor loading and supports optional restricted
browser error reports. CI checks the production route budgets, axe, the keyboard walkthrough
on three engines and the live local account flow. The automated route and console checks passed.
Manual keyboard coverage beyond the reviewed paths remains open. No hosted release or tester
invitations were authorised. P12 stays open until the B12 release gates and tester trial clear.

**B12 handoff (2026-12-27).** [Account APIs](../specs/account-data.md) and generated
contracts are available. The emailed cancellation link lands on `/deletion/cancel` with
explicit confirmation. F12 owns the remaining account screens, staff deletion control,
publication and enforcement of the current policy versions. B12 records acceptance only.

The admin screens planned here moved to F13 (18 Dec, [ADR-0018](../adr/0018-platform-administration.md)).
F12 keeps the customer side of beta readiness, and its accessibility and performance audits cover
the F13 console too.

## Objective

Prepare the web app for outside testers: accessible, fast, understandable on first use, honest
about limits and privacy.

## Scope

- Accessibility audit (WCAG 2.2 AA) across all screens; fixes.
- Performance budgets (largest contentful paint, bundle size per route); Monaco and charts lazy.
- First-run onboarding (short guided tour of describe → verify → report).
- Usage and limits screen; terms and privacy acceptance; account export and deletion.
- Error tracking (Sentry) in the browser; browser support matrix tested.

## References

Account data endpoints and the `admin.v1` deletion action (B12) · [`ai-plc-ui`](../../.claude/skills/ai-plc-ui/SKILL.md)

## Backend dependencies

**Consumes the account data endpoints** from B12, and the `admin.v1` deletion action for the
deletion button added to F13's user detail.

## Screens, routes and components

| Route             | Screen                                  |
| ----------------- | --------------------------------------- |
| `/settings`       | Usage, limits, data export, deletion    |
| `/projects`       | First-run guidance and replay           |
| `/terms`, `/privacy` | Public dated policy texts             |

## State management and data fetching

Standard queries.

## API calls

`GET /v1/me/export` · `DELETE /v1/me` · `GET /v1/me/terms` · `POST /v1/me/terms` ·
`POST /v1/admin/users/{user_id}/deletion` (a button on F13's user detail)

## Live-run and real-time considerations

Graceful behaviour on slow networks verified on throttled connections.

## Accessibility and `ai-plc-ui` checks

Full audit; every finding fixed or recorded.

## Testing requirements

| Level         | Requirement                                                   |
| ------------- | ------------------------------------------------------------- |
| Accessibility | Automated (axe) on every route plus manual keyboard pass      |
| Performance   | Budgets checked in CI                                          |
| E2E           | Onboarding, export, deletion (by the user and by staff)       |

## Integration dependencies

B12 hosting and account data APIs; F13's console in place.

## Definition of Done

1. [ ] Accessibility audit complete with no open AA failures.
2. [x] Performance budgets met.
3. [x] Onboarding, usage and privacy screens complete. Staff deletion added to F13's user detail.
4. [x] `ai-plc-ui` checklist passes for the new screens.

## Exit criteria

- P12 integration-complete; invited testers onboarded.

## Deferred items

- Teams, billing and SSO screens (product overview: Later).

---

# F13 — Platform Administration Console

**Status:** COMPLETE · **Backend pair:** B13 · **Can start before backend:** design and layout only · **Target window:** May, after B13 and **before F12**

## Implementation notes from B13 (27 Dec 2026)

The customer routes required by [auth.v1 §13](../specs/auth.md) shipped with B13.
Sign-up accepts the beta invitation fragment and retains normal verification.
`/mfa-reset` and `/mfa-reset/cancel` discard the fragment on load and require deliberate submission.
The staff fixture and live Mailpit test cover TOTP sign-in, the invitation and recovery.
[admin.v1](../specs/admin.md) and the generated client are available. A recovery code gives
30 minutes of reads. Writes require TOTP within ten minutes. Registration and invitations
are administrator-only, including reads. The console and its design review remain F13 work.

## Objective

A console for platform staff that shows the state of the whole product at a glance and lets them
act on it safely: every action states what it does, asks for a reason, confirms the staff
member's identity and leaves a record. It is visibly separate from the customer screens, so
nobody mistakes one for the other.

## Scope

- **Design first.** A "F13 in detail" section in `docs/design/spec.md` with mockups (overview,
  user detail, organisation detail, the action dialogs), approved before code, following the
  `ai-plc-ui` workflow. The console reuses the design system; it is dense and data-first, like the
  run workspace, not a marketing dashboard.
- **Entry and guard.** An "Admin console" link in the account menu only when `/v1/me` has a
  `platform_role`. `/admin` and everything below it render the app's not-found screen for anyone
  the API answers `404` (customers), so the console's existence is not shown. The admin route
  group is code-split, so customers never download it.
- **Console frame.** A persistent banner ("Admin console · <role>"), its own navigation, and a
  clear way back to the product. The banner stays visible in both themes and at 1024 px.
- **MFA verification.** For `mfa_required`, offer TOTP or a recovery code for reads.
  For `totp_required` on writes, offer only an authenticator code. Retry after successful
  reauthentication and show the remaining time in the banner (ADR-0018 §2).
- **Action dialogs.** Every write opens a dialog that says what will happen and to whom, requires a
  reason, runs the step-up when the API asks, and for platform-wide actions requires typing the
  action's name. Buttons the role cannot use are not shown to `support`; the server decides
  anyway (rule 4).
- **Screens:** overview, users (search, detail, actions), organisations (list, detail, actions),
  runs (list, metadata detail, cancel), usage and cost (charts by day, organisation, provider and
  model; budget), platform controls (AI and run switches, end every session, registration mode),
  beta invitations, deployments (read-only), audit log (filters), staff (read-only list).
- **Metadata only.** No screen shows program source, specifications, prompts, agent logs or
  traces; a run's detail links to nothing inside the customer's project.

## References

`admin.v1` (B13) · [ADR-0018](../adr/0018-platform-administration.md) ·
[`ai-plc-ui`](../../.claude/skills/ai-plc-ui/SKILL.md) · [design spec](../design/spec.md)

## Backend dependencies

**Consumes `admin.v1`** and `platform_role` in `/v1/me` from B13.

## Screens, routes and components

| Route                              | Screen                                                                 |
| ---------------------------------- | ---------------------------------------------------------------------- |
| `/admin`                           | Overview: counts, health, spend against budget, switch states          |
| `/admin/users`                     | Search and list users                                                  |
| `/admin/users/[id]`                | Detail: profile metadata, memberships, sessions, limits, usage, recent audit; actions |
| `/admin/organizations`             | List and search organisations                                          |
| `/admin/organizations/[id]`        | Detail: members, counts, spend, deployments; actions                   |
| `/admin/runs`                      | Platform-wide run list with filters; metadata drawer; cancel           |
| `/admin/usage`                     | Spend charts and the global budget                                     |
| `/admin/platform`                  | Switches (AI calls, new runs), end every session, registration mode    |
| `/admin/beta`                      | Beta invitations                                                       |
| `/admin/deployments`               | Targets and deployments (read-only)                                    |
| `/admin/audit`                     | Audit log search                                                       |
| `/admin/staff`                     | Staff list (read-only; roles change by command)                        |

Components: `AdminFrame` (banner, navigation), `StaffActionDialog` (summary, reason, typed
confirmation, step-up), `MfaVerifyDialog`, `StatusChip` (active, suspended, paused), `MetricTile`,
`UsageChart`, `AuditTable`, `FilterBar`.

## State management and data fetching

TanStack Query with keys under `admin`; lists paginated with the API's cursors; mutations
invalidate the affected detail and the overview. Nothing admin is persisted in browser storage;
sign-out clears the cache as in F3 (`auth.md` §12.2). Polling for the overview's health tiles
(30 s) only while the tab is visible.

## API calls

Every `admin.v1` endpoint in B13's table; `GET /v1/me` for `platform_role`;
`POST /v1/auth/reauthenticate` with a code for MFA verification and step-up.

## Live-run and real-time considerations

No WebSocket: the run list refreshes on an interval while visible and on demand. Cancelling a run
shows its new state when the API confirms it, never optimistically.

## Accessibility and `ai-plc-ui` checks

Dialogs trap focus and restore it; the reason field is labelled and its error announced; status
chips never rely on colour alone; tables have headers and keyboard row actions; charts have a
table alternative. Checked at 1440 px and 1024 px in both themes.

## Testing requirements

| Level     | Requirement                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------ |
| Unit      | Action dialog (reason required, typed confirmation, step-up retry); role-based visibility; filter state |
| Component | Every screen's loading, empty, error and denied states                                           |
| E2E (live) | Staff fixture signs in with TOTP; customer gets not-found on `/admin`; `support` cannot see administrator actions and is refused if forced; suspend a user → that user's open session is signed out on its next request; pause AI → an agent run cannot start; end everyone's sessions; audit view shows each action with its reason; no content fields on any admin page |
| Accessibility | axe on every admin route; keyboard pass through each action dialog                          |

## Integration dependencies

B13 seed data (staff users with development TOTP secrets, suspended samples) and the staff
Playwright fixture.

## Definition of Done

1. [x] Design section and mockups approved before code.
2. [x] Every route in the table exists, reachable only by staff; customers see not-found.
3. [x] Every action goes through `StaffActionDialog` with reason, step-up and, where needed,
   typed confirmation.
4. [x] Loading, empty, error, denied and disconnected states on every data view.
5. [x] No page shows customer content.
6. [x] `ai-plc-ui` checklist passes; checked at 1440 px and 1024 px.
7. [x] Unit, component and live end-to-end tests pass.

## Design review (27 Dec 2026, approved)

- [Design §20](../design/spec.md#20-f13-in-detail--platform-administration) and the
  [offline mockups](../design/mockups/admin.html) cover the overview, user and organisation
  details, and action dialogs. The [screenshots](../design/screenshots/) use the prefix
  `admin-` and show the four views at 1440 and 1024 px in light and dark themes.
- Chromium and axe checked seven preview states at 1440, 1024 and 390 px in both themes.
  The checks covered keyboard focus and return, role differences, reason and confirmation
  errors, and the recovery option. These checks cover the design only. The console and
  live P13 tests follow the approved design.
- The banner needs separate read and write expiries. The existing ten-minute MFA timestamp
  cannot distinguish a recovery code from TOTP. The additional session fields were
  documented in auth.v1 and admin.v1 before the API change.

## Implementation notes (27 Dec 2026)

- The account menu links staff to a separately loaded console. All 12 routes use the
  generated client and in-memory queries scoped to the signed-in operator. Customers
  see the product's not-found screen. Staff views contain only administrative metadata.
  Deployment and role lists are read-only. Below 1024 px all views are read-only.
- [auth.v1](../specs/auth.md) and [admin.v1](../specs/admin.md) now describe
  `admin_read_expires_at` and `admin_write_expires_at` on `GET /v1/me`. B13's access
  check and the banner use the same server deadlines. A server challenge immediately
  hides protected data even if the local timer still shows time remaining.
- Shared dialogs require a reason and the exact confirmation for switches and global
  revocation. A write can be retried once after authenticator verification. A network
  failure leaves the result uncertain and prompts the operator to check the audit log.
  Health refreshes every 30 seconds and runs every 15 seconds while visible.
- 50 console component tests and five browser scenarios covered access, recovery codes,
  reauthentication, keyboard focus, conflict handling and data states. The isolated
  [live walkthrough](../guides/development.md#platform-administration) verified both staff
  roles, customer isolation, suspension and reactivation, session loss, both pauses and
  the reasons in the audit log. All 12 routes passed axe. Layout checks covered both
  themes at 1024 and 1440 px. The live beta invitation and MFA recovery test also passed.
- The production build passed. `make check` completed in stages. All 20 import contracts,
  lint, type checks, 1,015 web tests including live health, OpenAPI and generated contracts
  passed. Of 2,074 selected Python tests, 2,062 passed on the first run, 11 lacked the
  schema or AVR tools at collection and one simulator case recorded a late step.
  Timing failures varied on rechecks. With the local service containers stopped, all
  27 driver tests and all 11 schema and firmware tests passed together. No timing limits
  changed. The containers were restarted and reported healthy.

## Exit criteria

- P13 integration-complete: the beta minimum (ADR-0018 §7) works from the console against the
  real API.

## Deferred items

- **Candidate:** a maintenance banner editor; consented support access screens; CSV export of
  lists; saved audit searches. See B13's Deferred items for the backend side.
