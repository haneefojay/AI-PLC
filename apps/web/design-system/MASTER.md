# Zoralogic design system

The reference for how the web app looks and how its controls behave. What the app does comes from
the specifications, ADRs and roadmaps, which take precedence (order of authority in `AGENTS.md`,
Part 2). Approved by Haneef on
17 Dec 2026 (phase F0). Tokens live in `src/app/globals.css`; this document explains them and the
rules for using them. Change a token here and in `globals.css` together, and re-run the contrast
test (`src/app/tokens.test.ts`). The interface design built on it (workspace layout, editor,
playground) is in [`docs/design/spec.md`](../../../docs/design/spec.md), approved 17 Dec 2026;
its additions are recorded in §2 "Code" and §8 below.

## 1. Direction: "Control cabinet"

Zoralogic is a tool for controls engineers who write PLC logic, verify it against a simulated
plant and deploy it to real equipment. The interface borrows from the panel shop, not from
consumer SaaS:

- **Neutral surfaces** (ISA-101 high-performance HMI). Grey panels, like an enclosure's paint, so
  that colour stands out when it means something.
- **Colour only for meaning** (IEC 60073). Red is danger, amber is warning, green is success, blue
  is "you must act", magenta is energised. Normal and connected states stay neutral, not green.
- **One brand accent**, teal-cyan, used only for primary actions and the focus ring. It sits
  between green and blue in hue and is tested to stay clear of both (≥25° hue separation).
- **The one bold element is the tag chip**, drawn as an engraved legend plate
  (`START_PB │ %IX0.0`), because tags appear on every screen.
- Dense, quiet, precise. Borders instead of shadows. No gradients, glass, glows or decoration.

## 2. Colour

The palette came from an external design agent working from the project brief, then was checked
against the `ai-plc-ui` skill (§3) and WCAG 2.2 AA. All 60 text/UI pairs per theme pass; the
contrast test enforces this in CI.

### Surfaces and text

| Token           | Light     | Dark      | Use                                          |
| --------------- | --------- | --------- | -------------------------------------------- |
| `canvas`        | `#eceef0` | `#141619` | App background                               |
| `panel`         | `#f7f8f9` | `#1c1f24` | Panes, tables, dialogs, inputs               |
| `sunken`        | `#e1e4e8` | `#0e1012` | Wells, code, tag plates, hover rows          |
| `border`        | `#c5cbd3` | `#2e333b` | Dividers                                     |
| `border-strong` | `#737b85` | `#6b7380` | Input and control edges, overlay edges (≥3:1) |
| `fg`            | `#181b1f` | `#e6e9ed` | Body text (16.2:1 / 13.6:1 on panel)         |
| `fg-muted`      | `#525860` | `#9aa2ae` | Secondary text (6.8:1 / 6.4:1 on panel)      |
| `scrim`         | 45 % ink  | 60 % black | Modal overlay                               |

### Brand accent

| Token             | Light     | Dark      | Use                                        |
| ----------------- | --------- | --------- | ------------------------------------------ |
| `primary`         | `#0b6e80` | `#22b8cf` | Primary button, focus ring, selected item  |
| `primary-hover`   | `#085a69` | `#3bc9db` | Hover                                      |
| `primary-pressed` | `#064754` | `#159cb0` | Active                                     |
| `primary-fg`      | `#ffffff` | `#0b1215` | Text on primary (5.9:1 / 7.9:1)            |

At most one primary button per view. The accent is never used for status.

### Semantic colours

Each has a fill, `-fg` (text on the fill), `-text` (coloured text on surfaces), `-surface` (tint)
and `-border`.

| Meaning   | Token       | Light fill | Dark fill | Use                                                   |
| --------- | ----------- | ---------- | --------- | ----------------------------------------------------- |
| Danger    | `danger`    | `#c81e1e`  | `#ef4444` | Failed verification, alarm, E-stop, destructive action |
| Warning   | `warning`   | `#ca6a04`  | `#f59e0b` | Abnormal, stale, retrying, not verified               |
| Success   | `success`   | `#15803d`  | `#22c55e` | Verification passed (sparingly)                       |
| Action    | `action`    | `#1d4ed8`  | `#3b82f6` | Mandatory human step: confirm spec, approve deploy    |
| Energised | `energised` | `#a21caf`  | `#d946ef` | Ladder power flow, active outputs                     |

`-text` contrast on panel, light / dark: danger 6.1 / 6.0, warning 6.7 / 9.9, success 6.7 / 9.5,
action 8.2 / 6.5, energised 7.7 / 6.7.

### Colour-vision notes

- Protan and deutan separation of the accent from the semantic hues is good.
- Tritan separation of accent and action is weak; tritanopia is rare, and every state also has an
  icon and text.
- Dark theme `action` vs `energised` under protanopia is ΔE 8.3 (close). They never appear as the
  same kind of mark: action is a button or badge with text, energised is a rung or tag highlight.

### Rules

- No raw colour values in components. ESLint rejects hex, `rgb()`, `hsl()` and `oklch()` literals
  in `src/**/*.{ts,tsx}`; use the Tailwind utilities generated from the tokens (`bg-panel`,
  `text-danger-text`, `border-border-strong`).
- Colour never carries meaning alone: pair it with an icon, a shape or text.
- shadcn variable names (`background`, `card`, `muted`, `destructive`, `ring` …) are mapped onto
  these tokens in `@theme inline`, so third-party components pick up the palette.

### Code: syntax and diffs (added 17 Dec 2026)

| Token         | Light                     | Dark      | Use                                                       |
| ------------- | ------------------------- | --------- | --------------------------------------------------------- |
| `syn-type`    | `#3f5d78`                 | `#9db4c9` | Types and standard function blocks (`BOOL`, `TIME`, `TON`) |
| `syn-literal` | `#7d5a1e`                 | `#d0ad78` | Numbers, `TRUE`/`FALSE`, time literals (`T#5s`), strings   |
| `diff-add`    | = `success-surface`       | same      | Added line in a "Changes" view, with a `+` glyph          |
| `diff-del`    | = `danger-surface`        | same      | Removed line in a "Changes" view, with a `−` glyph        |

- Syntax highlighting uses only `fg` (keywords, bold), `fg-muted` (comments in italic, operators),
  `syn-type` and `syn-literal`. Red, amber, green, blue, magenta and the accent are never used for
  syntax, so a compiler marker cannot be mistaken for a keyword. Contrast: 4.9:1 or better on
  every surface and diff tint, in both themes (checked in the contrast test).
- Direct addresses in code (`%IX0.0`, `%QX0.1`, `%IW0`) are drawn as small engraved plates
  (`sunken` with a `border`), the inline form of the tag chip.
- Diff tints appear only inside a view labelled "Changes", always with the `+`/`−` gutter glyph and
  a text summary ("+10 −2 lines"); the meaning never rests on the colour.

## 3. Typography

**Atkinson Hyperlegible Next** (UI) and **Atkinson Hyperlegible Mono** (tags, addresses, code,
values), self-hosted through `@fontsource-variable` and `next/font/local`, so there is no CDN and
the app works offline at a demo. Chosen because the family separates `I l 1` and `O 0`, which
matters for tags like `T2_HIGH` and addresses like `%IX0.0`. The design agent's proposal (Mona
Sans, Commissioner, Red Hat Mono) was not adopted; its size scale was.

| Utility            | Size / line | Weight | Use                          |
| ------------------ | ----------- | ------ | ---------------------------- |
| `text-headline-lg` | 20 / 28     | 600    | Page title                   |
| `text-headline-md` | 15 / 20     | 600    | Section, dialog title        |
| `text-title-sm`    | 13 / 18     | 600    | Pane title, table group      |
| `text-body-md`     | 13 / 19     | 400    | Body (default)               |
| `text-body-sm`     | 12 / 17     | 400    | Secondary text, help         |
| `text-label-md`    | 12 / 16     | 600    | Buttons, table headers       |
| `text-label-sm`    | 11 / 14     | 600    | Badges                       |
| `text-code-md`     | 12 / 18     | 400    | Code, values (mono)          |
| `text-code-sm`     | 11 / 15     | 500    | Tag chips (mono)             |

Mono text uses tabular figures and a slashed zero. Sentence case everywhere; no all-caps eyebrows,
no Title Case buttons. The Structured Text editor uses 12.5 / 19 px mono, which suits Monaco's
integer line height.

## 4. Space, shape and density

- 4 px spacing grid (Tailwind defaults).
- Radius: `rounded-sm` 4 px for controls and badges, `rounded` 6 px for panes and dialogs,
  `rounded-md` 8 px only where something needs to read as a separate object.
- No shadows (all shadow tokens are `none`). Overlays are separated by `border-border-strong` and
  the scrim.
- Control heights: 32 px default, 28 px small, 24 px extra small (also the minimum target size).
- Header 40 px; pane headers 32 px.

## 5. Motion

- State changes 120 ms, ease-out (`--default-transition-duration`). Panes use `--ease-pane`.
- The design agent proposed 80 ms; it was raised to 120 ms to meet the `ai-plc-ui` §7 range of
  120–240 ms.
- No entrance animations on primitives; skeletons are static (no pulse).
- `prefers-reduced-motion: reduce` turns all animation and transition off.

## 6. Focus and keyboard

- Every interactive element shows a 2 px `primary` outline with a 2 px offset on
  `:focus-visible`.
- A skip link ("Skip to main content") is the first focusable element.
- Destructive confirmations focus the safe choice first (for example "Keep running").
- Menus and selects highlight the active item with the accent (`bg-primary text-primary-fg`).

## 7. Voice

Plain, specific, calm. Say what happened and what to do next. Sentence case
("Approve and deploy", not "Approve & Deploy to PLC"). Errors show the code and the request id so
a user can quote them. Generated logic always carries "Draft — requires engineer review" even after
a deployment is approved (deploy.v1).

## 8. Components

### Primitives (`src/components/ui/`)

shadcn/ui (new-york, Radix) restyled to the tokens: button, badge, input, textarea, select, label,
dialog, alert-dialog, dropdown-menu, tabs, table, tooltip, toast (sonner), skeleton, scroll-area,
resizable, slider (F2: optional `marks` on the track and an `aria-valuetext`; a 14 px thumb with a
28 px hit area). Keep Radix's focus and ARIA behaviour when restyling. Button variants: `default`
(primary), `action`, `destructive`, `outline`, `secondary`, `ghost`, `link`. Badge tones match the
semantic colours plus `neutral` and `outline`.

### Domain primitives (`src/components/domain/`)

| Component             | Purpose                                                                       |
| --------------------- | ----------------------------------------------------------------------------- |
| `TagChip`             | Legend plate: tag, address, optional value; `energised` adds magenta and an sr-only label |
| `StatusBadge`         | Tone + icon + text; optional busy spinner                                      |
| `VerificationBadge`   | Outcome and level 1–3 (ADR-0008, Proposed; labels may change in B5)            |
| `DraftLabel`          | "Draft — requires engineer review"                                            |
| `ScriptedLabel`       | "Scripted model" or "Model not recorded", neutral, beside an outcome or a version (F7, design spec §16.1) |
| `EmptyState`          | What is missing and the next step                                              |
| `ErrorState`          | Message, code with HTTP status, copyable request id, Retry only if retryable  |
| `ConnectionIndicator` | Connected (neutral), connecting, reconnecting (warning), offline (danger)     |

### Shell (`src/components/shell/`)

Header (product mark, breadcrumb slot, API status, theme toggle), nav rail, and
`WorkspaceLayout`: resizable left / centre / right panes, the centre split into the program over a
collapsible evidence dock (F4, design spec §3 and §13).

**The workspace has one fixed shape; stages change focus, not layout.** Spec on the left, program in
the centre with the evidence dock below it, agent on the right, stage bar on top, status bar at the
bottom. Pane sizes, states and shortcuts: `docs/design/spec.md` §3–§8.

### Workspace components (added 17 Dec 2026, built from F1)

| Component      | Purpose                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------- |
| `StageBar`     | F5's workflow stages at the left of the run bar: Describe, Spec, Generate & verify; done, current or locked (with reason), with the result in words. F9 adds the last two |
| `StEditor`     | Monaco Structured Text editor: edit, read-only and diff modes, compiler markers, stale results  |
| `ProblemsList` | Compiler diagnostics: severity icon and word, unchanged message, location or "End of file"      |
| `EvidenceDock` | Assertions, trace and plant, problems and run log, following the shared selection               |
| `AgentPane`    | The right pane (F5): `SpecConversation`, `OpenQuestions`, the spec block, `AgentRounds` and `Composer`, as log blocks, no bubbles |
| `SpecEditor`   | The spec as tables and lists edited in place, each problem under its cell; read-only for confirmed versions and phones. `SpecView` adds versions, sync state and empty states |
| `AgentRounds`  | One block per round: version, state, diagnostics, failing checks, changes. Only the run's own verdict says "Passed" |
| `ProgramExplanation` | The model's words about its program, under the verdict, labelled as the model's, with the draft label |
| `StatusBar`    | Connection, run or compile state, selection, cursor, compiler and runtime versions              |
| `RunBar`, `StageTimeline` | F4's top bar: plant, the run's stages (queued to result) with detail, elapsed time, Run or Stop run at the right end |
| `VerificationReport` | The stored report as plain, semantic text: outcome, level, draft label, scenarios and assertions with failure windows, provenance; route-independent (reused by F7) |
| `RunsPane`     | The current run and the run history (F4), behind the Agent pane's "Run history" button          |

`StEditor` and `ProblemsList` (`src/components/editor/`) and `StatusBar`
(`src/components/shell/status-bar.tsx`, placed through `AppShell`'s `statusBar` slot) were built in
F1 and are used by `/playground`; the run components live in `src/components/run/` (F4) and the agent
components in `src/components/agent/` (F5).

### Ladder components (added 22 Dec 2026, built in F6)

| Component         | Purpose                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------- |
| `LadderDiagram`   | `ladder.v1` as an IEC 61131-3 diagram in SVG: rails, contacts, coils, blocks with pins, ST blocks; wraps long rungs; selection, zoom, arrow keys, print |
| Power states      | On: `energised` and 3 px. Off: `fg-muted`, 1.5 px. **Not recorded: dashed, never drawn as off.** Each is also in the element's name |
| `StStrip`         | The selected rung's ST lines under the ladder; collapsible, remembered                          |
| `LadderEditPanel` | One row for the selected element: NO/NC, preset or comment, with compile preview and Save version |

They live in `src/components/ladder/`. Behaviour, sizes and keys: `docs/design/spec.md` §15.

### Plant and trace components (added 17 Dec 2026, built in F2)

| Component          | Purpose                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------- |
| `PlantView`        | The plant drawn from its definition's diagram, every device's state at the cursor in words; `role="img"` named with all states |
| Plant symbols      | Tank, settling tank (with its turbidity), valve, pump, air pump, motor, level switch, level sensor, turbidity sensor, pushbutton, selector, E-stop, lamp: shape or fill plus words; energised in magenta; a fault is a dashed `warning` frame with FAULT INJECTED, what the fault does and what the input should read |
| `TraceViewer`      | Rows of tag chips and values at the cursor; BOOL steps (outputs on in `energised`), analog lines with units, fault and operator lanes, failure windows, the dashed "should have read" line; zoom, pan, keyboard; rows virtualised above 40 |
| `PlaybackControls` | To start, play or pause, step, speed (0.25–4×), time slider with fault marks, time; "Follow live" for a streamed trace |
| `TraceStore`       | Columnar trace for the viewers: whole trace or appended chunks (F4's live stream), read with `useSyncExternalStore` |
| `usePlayback`      | The one clock shared by the plant, the trace and the I/O table                                |

| `PassiveSymbol`    | Equipment that is drawn and not simulated (filter column): `fg-muted`, no state, says "not simulated" (F7) |
| `EnlargePlant`     | Button and dialog that show the plant drawing at nearly the window's size, at the same cursor (F7) |

They live in `src/components/plant/` and `src/components/trace/`, are used by `/plants/[id]` and
are reused by the evidence dock's "Trace and plant" tab (F4). The workbench shows every symbol in
every state and a recorded trace with a fault, the ghost line and a failure window. Behaviour,
sizes and keys: `docs/design/spec.md` §11.

The trace's failure window is a flat `danger-surface` tint with a `danger` edge (no hatching or
gradients).

### Report and benchmark components (added 23 Dec 2026, built in F7)

| Component       | Purpose                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------- |
| `ReportPage`    | `/reports/[run]`: the verification report, plant and trace, ladder and Structured Text in one read-only column |
| `ReportPrint`   | The report made for paper; replaces the page while printing                                     |
| `StListing`     | Every line of a program, numbered, as plain text that can be selected and printed               |
| `RateChart`     | Rates as horizontal bars on one 0–100 % scale: held out filled, visible outlined, both neutral, each with its counts; always beside its table |

They live in `src/components/report/` and `src/components/benchmark/`. Behaviour: `docs/design/spec.md` §16.

### Export (added 23 Dec 2026, built in F8)

| Component      | Purpose                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------- |
| `ExportMenu`   | The Export button and its dialog: the version's verification status first, then `.st` and PLCopen XML, each with a Download button or the reasons why it is not available |
| `ExportDialog` | The dialog alone, for a place that opens it from a menu; `openerRef` is where the focus returns |

They live in `src/components/export/`. Behaviour: `docs/design/spec.md` §17. Printed pages all have the draft label
and "Page n of m" at their foot.

### States

Every data view designs four states: loading (static skeleton), empty (`EmptyState`), error
(`ErrorState`) and disconnected (`ConnectionIndicator`). The workbench at `/workbench`
(development only) shows each primitive in each state, in both themes, with wastewater I/O as
sample data.

## 9. Data fetching

- Server state through TanStack Query (`src/lib/api/query.ts`): retry only `ApiError`s marked
  `retryable`, at most three times with backoff; no retry on 4xx; mutations never retry.
- Every request sends an `X-Request-ID`; errors arrive as a typed `ApiError`.
- **Live run data goes through the run-events hook (F4), never ad-hoc polling.**

## 10. Theme

Light, dark and system, stored in `localStorage` under `zoralogic-theme`. An inline script in
`<head>` sets the class on `<html>` before paint, so there is no flash.

## 11. What was considered and rejected

- `ui-ux-pro-max` generator output: navy with an emerald accent (green collides with "passed"),
  Outfit / Work Sans (generic), card-dashboard layout.
- Neutral ink as the accent (replaced by one hued brand accent at Haneef's request).
- Mona Sans, Commissioner and Red Hat Mono from the design agent (kept Atkinson for legibility of
  tags and addresses).
- 80 ms motion and Title Case labels from the design agent (see §5 and §7).

## 12. Landing page (added 20 Dec 2026)

The public landing page (`/`, design spec §12.2) is the one place that departs from the dense
workspace style, approved by Haneef on 20 Dec 2026. Everything else in this document still applies
there: the same tokens, fonts, logo, colour meanings, focus ring and voice, and no shadows or
gradients. What it adds, for the landing page only:

- **Type.** A display scale above `text-headline-lg`: the hero headline up to 96 px (800, tight
  tracking) and section headings up to 58 px. Body text 15–21 px.
- **Space.** Sections are 120 px apart vertically, in a 1200 px column.
- **Shape.** Rounder corners: 14–18 px on cards, 24–28 px on the walkthrough frame and the
  closing block, and pill-shaped (`rounded-full`) links that act as buttons. The 4/6/8 px radii in
  §4 stay the rule inside the app.
- **Motion.** The run walkthrough advances on its own and fades new content in (`animate-fade-in`,
  400 ms). It starts paused on its last step with `prefers-reduced-motion`, and has play/pause and
  step controls.
- **Hover.** Links and buttons in the header, footer and calls to action turn `primary` on hover.

