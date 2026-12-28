# Zoralogic interface design: workspace and F1

**Status:** Approved by Haneef, 2026-12-17 · **Covers:** the project
workspace (F4 + F5, with room for F2, F6, F7, F9) and the F1 Structured Text editor and
playground in full detail.

**Authority.** This design is guidance, not a contract. The specifications, ADRs and roadmaps come
first (order of authority in [`AGENTS.md`](../../AGENTS.md), Part 2). Where this document or a
mockup disagrees with them, or with the real system's behaviour, they win and this document is
corrected in the same change. The mockups' sample programs, compiler messages and numbers are
illustrations.

This document goes with the mockups in [`mockups/`](./mockups/). Both are built on the approved
design system ([`apps/web/design-system/MASTER.md`](../../apps/web/design-system/MASTER.md)) and the
[`ai-plc-ui`](../../.claude/skills/ai-plc-ui/SKILL.md) rules. The mockups use the exact tokens from
`globals.css`, including the additions approved with this design and listed in §9.

## 1. How to view the mockups

Each mockup is one self-contained HTML file (fonts and icons inlined, no network). Open it in a
browser and choose the screen with query parameters:

| File | Parameter | Values |
| --- | --- | --- |
| `mockups/workspace.html` | `screen` | `spec`, `verify` (default), `review`, `deploy` |
| `mockups/playground.html` | `state` | `empty`, `idle`, `typing`, `compiling`, `clean`, `errors` (default), `warnings`, `eof`, `ratelimited`, `unavailable`, `timeout`, `offline`, `readonly`, `diff` |
| `mockups/plants.html` | `screen`, `scenario`, `t`, `tab`, and `zoom`, `playing`, `offline`, `trace` | See §11.1 |
| `mockups/admin.html` | `screen`, `role` | F13 design review, see §20 |
| all | `theme` | `light` (default), `dark` |

Example: `workspace.html?screen=review&theme=dark`. Screenshots of every screen at 1440×900 in both
themes, and the key screens at 1280×900, are in `screenshots/` (WebP).

## 2. Research: what we adopt and what we reject

| Source | Adopt | Reject |
| --- | --- | --- |
| **TIA Portal, Studio 5000, CODESYS** | The mental model engineers already have: project tree on the left, editor in the centre, a bottom "info / errors" area for compiler messages, tags with addresses everywhere. Ctrl+B to compile (TIA). A declaration block above the code. | Modal dialogs for everything, dense toolbars of unlabelled icons, colour-coded syntax that uses red/green/blue for ordinary keywords, separate windows for watch tables. |
| **Vendor AI assistants** (Siemens Engineering Copilot TIA, Rockwell FactoryTalk Design Studio Copilot, CODESYS MCP server, WAGO PLC Agent) | The assistant lives beside the project, not in a separate app; it reads the I/O list and compiler messages; output is reviewed before import. | A chat panel that only generates code. None of them show verification against a running process as the result; "review" means reading the code. Our result is the evidence, so the evidence gets a permanent place in the layout. |
| **Research tools** (LLM4PLC, Agents4PLC) | The loop itself: generate, compile, verify, repair, with the engineer guiding it. | Pipelines with no interface for the engineer to inspect a failed round. |
| **AI code editors** (Cursor and similar) | One review step per agent turn ("Review changes"), a diff per round, compile results in the same flow. Users complain loudly when edits are applied without a visible diff, so the diff is never skipped. | Chat bubbles, auto-applied edits, a review list that does not match what actually changed. |
| **High-performance HMI** (ISA-101 practice) | Grey by default, colour only for abnormal states, text with every colour, analog values shown in context, a hierarchy from overview to detail. | Saturated "dashboard" palettes and 3D plant graphics. |
| **The inspiration screenshot** (structural analysis app) | Numbered workflow stages across the top; agent panel beside the work with a "review changes" step; a tree with counts on the left; a bottom table that follows the selection; an informative status bar. | Its light pink and purple fills, 3D centre view and chat bubbles. Our stages are gated, so the stage bar shows locked, done, failed, current and "needs you". |

## 3. The workspace model

One fixed shape for the whole project. Stages change what is in focus, not where things are, so
an engineer never has to relearn the screen between describing, reviewing, verifying and deploying.

```text
┌ Header 40 ─────────────────────────────────────────────────────────────────────────────────┐
│ Zoralogic  Projects / Wastewater SBR rig / sbr_cycle          usage · connection · theme · user │
├─Rail 44─┬ Stage bar 44 ─────────────────────────────────────────────────────────────────────┤
│         │ ✓1 Describe › ✓2 Spec › ③ Generate & verify › 🔒4 Review & approve › 🔒5 Deploy   [stage action] │
│         ├ Spec 264 ─────┬ Program (flex) ─────────────────────────┬ Agent 384 ─────────────┤
│ Projects│ tree + counts │ ST │ Changes · version · Draft          │ run log: questions,     │
│ Play-   │ inputs        │ ─────────────────────────────────────── │ spec, rounds with       │
│ ground  │ outputs       │ editor / spec review / diff             │ compile, assertions,    │
│ Plants  │ timers, steps │                                         │ faults, changes         │
│ Bench-  │ interlocks    ├ Evidence dock 236–300 ──────────────────┤                         │
│ mark    │ assertions    │ Assertions │ Trace & plant │ Problems │ │ composer                │
│         │ faults        │ Run log                                 │                         │
├─────────┴───────────────┴─────────────────────────────────────────┴─────────────────────────┤
│ Status bar 24: connection · run state · selection · cursor · compiler · runtime · plant level │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

| Region | Holds | Why here |
| --- | --- | --- |
| **Left: Spec** | The confirmed I/O spec as a tree with counts: digital inputs and outputs (tag chips), analog, timers, sequence steps, interlocks, assertions (with live status), fault scenarios; the plant and verification level at the foot. | The spec is the contract the program is checked against. Engineers start from the I/O list in every PLC tool, so it sits where the project tree sits in TIA or CODESYS. |
| **Centre: Program** | Structured Text editor (`<StEditor>`), the Changes view (diff between rounds) and, from F6, the Ladder view. Before the spec is confirmed, the centre shows the spec review instead, with the Program tab locked. | The program is the thing being approved, so it gets the most space. The draft label sits in its toolbar, never off screen. |
| **Bottom: Evidence dock** | Assertions table, Trace and plant, Problems, Run log. Grows to 300 px during verification; 236 px otherwise; collapses to a 33 px bar. | Evidence must be next to the code it judges. A failed assertion, the trace window and the ST lines are visible together. |
| **Right: Agent** | A structured run log (not chat bubbles): your description, the agent's questions and your answers, spec proposals, one block per round, explanations and open points. Composer at the bottom. | The agent is a collaborator beside the work, like the copilots in vendor tools. Its log reads top to bottom as the history of the program. |
| **Status bar** | Connection, run state, current selection with reference count, cursor position, language, compiler and runtime versions, plant and level. | Provenance and state at a glance, without opening anything. |

**Selection is shared.** Selecting a tag, step, assertion or problem anywhere highlights it
everywhere: the tag chip in the spec tree, every occurrence in the editor, its row in the trace,
its symbol in the plant and its count in the status bar. The verify mockup shows `T2_HIGH`
selected, and the failed assertion A8 linked to ST lines 36 and 47.

**Moving between stages.** The stage bar is the only navigation between stages; each stage's single
main action sits at its right end, so the next step is always in the same place:

| Stage | Main action | Unlocks when |
| --- | --- | --- |
| 1 Describe | Send (composer) | Always open |
| 2 Spec | **Confirm spec vN** (action blue) | The agent has proposed a spec and its assumptions are checked |
| 3 Generate & verify | Stop run (outline); runs start on confirmation | Spec confirmed |
| 4 Review & approve | **Review & approve** opens a request for the exact passed run | Verification passed at the chosen level |
| 5 Deploy | **Deploy** opens deployment history and status | The open run qualifies for a deployment request |

Editing a confirmed spec creates a new version and sends stages 3–5 back to locked. A locked stage
shows a dashed number and a lock; its tooltip and accessible description say why it is locked.

## 4. Layout grid and pane sizes

4 px spacing grid. Pane widths are CSS variables so the dev session can bind them to the resizable
panes from F0 (`WorkspaceLayout`).

| Element | 1440 × 900 | ≤ 1360 (checked at 1280) | Min / max when resized |
| --- | --- | --- | --- |
| Header | 40 | 40 | fixed |
| Stage bar | 44 | 44 | fixed |
| Nav rail | 44 | 44 | fixed |
| Spec pane (`--left`) | 264 | 232 | 200 / 360, collapsible to 0 |
| Agent pane (`--right`) | 384 | 344 | 320 / 520, collapsible to 0 |
| Centre (program) | flexible, ≈ 746 | flexible, ≈ 658 | min 480 |
| Evidence dock | 300 in Verify, 236 otherwise | same | 33 (collapsed) / 60 % of the centre |
| Trace name column (`--tn`) | 164 (tag + address) | 104 (tag only) | — |
| Plant panel in the dock (`--plant`) | 320 | 264 | — |
| Editor toolbar | 36 | 36; hides the shortcut hint and the "0 problems" text | — |
| Status bar | 24 | 24 | fixed |

**1024 px (tablet).** The agent pane becomes an overlay sheet from the right (toggle in the stage
bar). The spec pane stays open and collapses to nothing, as at every width; a button with its name
in the bar opens it again. Phone: read-only run status, reports and approval history only
(`ai-plc-ui` §2).

**Built in `WorkspaceLayout` (21 Dec 2026).** The F0 layout frame now follows this table, in the
§3 shape (the dock under the centre column only, the right pane at full height):

- **Pixel sizes.** The side panes open at the 1440 or ≤ 1360 width, keep their width in pixels
  when the window grows or shrinks, and stop at their minimum and maximum; the centre takes the
  rest and never goes below 480. The dock opens at 236, stops at 60 % of the centre column, and
  has an open minimum of 120 (not in the table above; it keeps a few rows visible). It grows to
  300 when a run starts and opens at 300 on a run's page, unless the engineer has set its height.
- **Collapse.** Each pane collapses fully (the side panes to 0, the dock to its 33 px bar, which
  is the 32 px pane header and its border) with the button in its header, the keyboard (§7), or
  by dragging its separator past the minimum. Focus inside a pane that collapses moves to the
  centre; a collapsed pane's content leaves the tab order. While a side pane is collapsed, a
  button with its name in the run bar ("Program", "Runs") opens it and moves focus into it. A tab
  of the collapsed dock opens the dock.
- **Overlay sheet.** Where the three minimums do not fit side by side (a window of about 1046 px
  or less, so 1024), the right pane is a 344 px sheet over the centre. It starts closed, opens from
  "Runs" in the run bar or with `Ctrl Shift 3`, and closes with `Esc`, its close button or the same
  shortcut. In a window with room again the pane returns to its place. The Program pane stays 232
  wide at 1024.
- **Saved per browser.** Pane sizes and collapsed state are kept in `localStorage`
  (`zoralogic-workspace-layout`, a UI preference that stays after sign-out, like the theme). What
  the user does is saved; what the layout does by itself is not: with nothing saved, the right
  pane starts collapsed below 1280 px, where the three minimums do not fit beside the rail, and
  that does not change what a wide monitor opens with.
- **Below 1024 px** the workspace shows the screen's read-only view instead of the panes (§13.9
  for runs); 768 to 1023 px gets the same view as a phone. A workspace that was open stays mounted
  behind it, so the editor keeps its text and undo history when the window is wide again.
- **Input.** The workspace needs a keyboard and a mouse or trackpad. On a tablet that means an
  attached keyboard and pointer; touch is not supported for the editor, separators, trace or
  plant view for now. When touch support comes, it belongs to those components, not to the
  layout.

## 5. Components and their states

### 5.1 StageBar (new)

Ordered `<nav aria-label="Workflow stages">`; each stage is a button when reachable, plain text
when locked.

| State | Number badge | Text | Notes |
| --- | --- | --- | --- |
| Done | Filled `fg` circle with check | `fg` + short result ("v2 confirmed") | Reachable |
| Current | 2 px `primary` ring, number | `fg`, 2 px `primary` underline | `aria-current="step"` |
| Needs you | `action` surface and arrow icon | `fg` + "needs you" in `action-text` | Also `aria-current="step"` |
| Failed | `danger` surface, octagon | "failed, round 2" in `danger-text` | Used when a run ends without passing |
| Locked | Dashed border, lock icon | `fg-muted` | Tooltip and accessible description give the reason |

### 5.2 SpecNavigator (left)

Groups with counts, expandable; tag rows use `TagChip` (`sm`); outputs that are on at the trace
cursor are energised (magenta plus the word "on"); a row with an injected fault shows the warning
icon and "fault". Assertions show pass, fail or not-yet-run icons with text in the row. States:
loading (static skeleton rows), empty ("No spec yet: describe your process to the agent"),
unconfirmed (badge "Unconfirmed", action tone), confirmed (badge "vN confirmed" with lock),
filter with no match.

### 5.3 StEditor (F1, reused from F4)

Props: `value`, `onChange`, `mode: "edit" | "readonly" | "diff"`, `diagnostics`, `diffBase`,
`highlight` (lines related to a selected failure), `selection` (identifier to mark), `stale`.

| Part | Behaviour |
| --- | --- |
| Toolbar (36 px) | File name and "edited" marker · mode control (`ST`, `Changes` in the workspace, `Ladder` added in F6; `Edit`, `Changes vs example` in the playground) · version select · **draft label** (workspace) · compile status badge · "Compile when I pause" · Compile button with `Ctrl B` hint · overflow menu |
| Gutter | Line numbers; severity icon (octagon for errors, triangle for warnings) beside the number; current line in `fg` |
| Markers | Wavy underline on the reported span (`danger` or `warning`), line tint (`danger-surface` / `warning-surface` at 70 %), and the compiler's message at the end of the line, unchanged |
| End-of-file error | A diagnostic with `line: null` renders as a red "End of file" row after the last line, with the message unchanged. The API never invents a location, and neither does the editor |
| Stale results | While editing or compiling, previous markers stay, dimmed to 45 %, and the problems list says which time they are from |
| Related lines | Lines linked to a selected failed assertion get a 3 px `danger` bar and a light tint, plus a banner above the code with "Show in trace" |
| Identifier selection | All occurrences get a `primary` 18 % tint with an outline |
| Diff mode | Unified diff, two line-number columns and a `+` / `−` column; added lines `--diff-add`, removed lines `--diff-del`; hunk navigation; "Side by side" when the centre is ≥ 900 px. Always read-only |
| Read-only mode | Lock badge, no caret, no compile; "Edit a copy" (playground) or "Open vN to edit" (workspace) |
| Minimap strip (12 px) | Viewport position plus error and warning ticks |

**Syntax colours (§9.1).** Keywords `fg` bold; types and standard function blocks
(`BOOL`, `INT`, `TIME`, `TON`, `CTU`, `R_TRIG`) steel `--syn-type`; literals (numbers, `TRUE`,
`T#5s`, strings) bronze `--syn-literal`; comments `fg-muted` italic; operators `fg-muted`;
direct addresses (`%IX0.0`, `%QX0.1`, `%IW0`) as small engraved plates (`sunken` with a border),
echoing the tag chip. Red, amber, green, blue and magenta are never used for syntax, so a marker
can never be mistaken for a keyword.

**Monarch grammar tokens** (F1 implements these): `keyword`, `type` (elementary types and standard
FBs), `number`, `time` (`T#`/`TIME#` with units `d h m s ms us ns`, case-insensitive),
`string`, `boolean`, `address` (`%[IQM][XBWDL]?\d+(\.\d+)*`), `comment` (`(* *)` across lines,
and `//`), `operator`, `identifier`. Folding on `VAR…END_VAR`, `IF…END_IF`, `CASE…END_CASE`,
`FOR…END_FOR`, `WHILE…END_WHILE`, `REPEAT…END_REPEAT`, `PROGRAM…END_PROGRAM`, `FUNCTION_BLOCK…`.
Snippets: `ton`, `tof`, `ctu`, `case`, `if`, `var`.

### 5.4 ProblemsList (F1)

Columns: severity icon, severity word, message (monospace, the compiler's text unchanged),
location ("Ln 21, Col 30", or "End of file"). Errors first, then warnings, in the compiler's
order. Selecting a row moves the editor to that line and column; Enter does the same from the
keyboard; F8 and Shift+F8 step through problems from the editor. The header shows the compiler,
duration and time of the result ("strucpp 1.0.0 · 1.9 s · 10:14:07"). States:

| State | Shown |
| --- | --- |
| Nothing compiled | "Nothing compiled yet. Problems from the compiler appear here, linked to their lines." |
| Not compiled since load | "Not compiled yet. Press Compile (Ctrl B), or pause typing for 1.5 s." |
| Clean | Check icon, "No problems.", what compiled, with which compiler, how long |
| Errors / warnings | The list. Warnings only adds "Warnings do not stop the program from compiling." |
| End of file | One row located "End of file", plus "The compiler gave no line for this error. It is shown at the end of the file." |
| Stale (typing, compiling) | A line saying what is happening, then the previous list at 60 % with its time |
| Rate limited (429) | Warning banner with the `Retry-After` countdown; previous list below |
| Unavailable (503), timeout (504) | `ErrorState`: title, what happened, that the program is safe, code + HTTP status, copyable request id, Retry (both are retryable) |
| Too large (413) | `ErrorState` "Program is over 64 KiB (n KiB)": not retryable, no Retry button; the status bar size counter turns `warning` above 56 KiB |
| Offline | Previous list with its time; the reason is in the editor banner and the status bar |

### 5.5 EvidenceDock (F4–F5)

Tabs with counts: **Assertions** (count in `danger` when any failed), **Trace & plant**,
**Problems**, **Run log**. The right of the header names the round and scenario shown. The dock
follows the selection: selecting A8 in the agent log or the spec tree opens Trace & plant at
A8's failure window.

- **Assertions table**: ID, plain-language rule, result (badge with icon and text: Passed,
  Failed, Not run, Handled for faults), number of checks, history ("failed in r2"). Side panel:
  verification level, what was simulated, provenance (program version and hash, compiler, runtime,
  scans) and "Open report".
- **Trace** (logic-analyser style, F2 component): one row per signal with its tag chip; digital
  signals as step lines; analog as a line with its limit dashed in `danger-border`; energised
  outputs drawn in `energised` with a light fill; a signal with an injected fault shows the warning
  icon on its chip and a dashed "what it should have read" ghost. The failure window is tinted
  `danger-surface` from the deadline, with a `danger` edge and a label ("T#8m limit"). Cursor with a
  time readout; zoom buttons; time axis in seconds of trace time (`trace.v1` records wall-clock
  time; plant time waits for faster-than-real-time simulation, §11.9). The mockup's minutes are
  illustrative.
- **Plant** (F2 component): P&ID-style symbols at the trace cursor. Tank level by fill plus a
  percentage; pumps filled `energised-surface` with a magenta outline and the word "running" when
  on; an overflowing tank gets a `danger` outline and "100 % · overflow"; an injected fault gets a
  dashed `warning` frame and the words "FAULT INJECTED" with the fault ("stuck at FALSE").
  Text alternative: the SVG's accessible name lists every device state.

### 5.6 AgentLog and Composer (F5)

Entries in time order, newest at the bottom, each with author and time in a small header. No
bubbles: your messages have a 2 px left rule; the agent's are plain text.

| Block | Content | Tone |
| --- | --- | --- |
| Questions | Each question with your answer; unanswered questions are inputs | Neutral; "needs you" while open |
| Spec proposed | Counts of I/O, steps, checks, the plant; "Needs you" until confirmed, then "confirmed 09:12" with lock | Action while unconfirmed |
| Round n | Compile result, assertions passed (failing ones listed as links to their evidence), fault scenarios, line changes with **Review changes**; live steps show a spinner and "Compiling with strucpp 1.0.0 · 1.1 s" | Danger outline if failed, success outline if passed, neutral while running |
| Explanation | What changed and why, in two or three bullets | Neutral |
| Open point | A decision the agent will not take alone (for example a missing reset input), with buttons | Action until resolved, then a neutral "resolved" block |

Composer: multi-line field, Attach, Tag (inserts a tag chip), Send (`Ctrl Enter`). While a round
is running, messages are queued and the field says so. Budget remaining is in the pane header.

### 5.7 Approval and deploy (F9)

- [deploy.v1](../specs/deploy-protocol.md) governs the two stages. A member selects a target
  for a passed run and requests deployment. The API returns compatibility problems or a request.
  Approval covers only this deployment. The program and report keep their draft labels.
- On the site's web server an owner or administrator reviews the exact program name, version,
  hash, verification level and result, target version, current runtime and board, requester,
  self-approval and any program being replaced. Use the session code dialog for MFA.
- The approval alert dialog focuses Cancel. Escape cancels. Show the hardwired E-stop warning.
  Require “I am at the rig and can see the tanks, pumps and valve” and exact typed name and
  version before **Approve and deploy**. An expired or changed review needs fresh confirmation.
- Show approver and time, status and history on /deployments. All members can stop immediately,
  including off site and on small screens. This is the only hardware action on a phone.
  If there is no confirmation after 10 s, direct the operator to the emergency stop.
- /targets shows runtime and board health separately from deployment history. On-site owners
  and administrators import a profile to register or version the site's target.
- There is no keyboard shortcut for approve, deploy or stop on hardware. They are deliberate
  clicks.

### 5.8 StatusBar (new)

24 px, `fg-muted`, items separated by 1 px rules: connection (circle icon, or `danger` "Offline"),
run or compile state (spinner while working), selection with reference count, cursor, language,
size against the 64 KiB limit (playground), compiler version, runtime version, plant and level.
Items with details (compiler, runtime) open a popover with the image and digest from
`GET /v1/toolchain/info`.

## 6. F1 in detail: `/playground`

The playground is the workspace's centre column lifted out: the same `StEditor`, the same dock
(Problems and Compiler tabs) and the same status bar. Instead of the spec, the left pane lists
examples. There is no stage bar because nothing is gated, and no agent.

**Compile behaviour.**

- Compile on demand: the button, `Ctrl B` (`⌘ B`), or the F7 key.
- Compile when the user pauses: 1.5 s after the last keystroke, on by default, can be switched off,
  and paused while rate-limited or offline.
- One request at a time per editor. A newer edit marks the result in flight as stale; when it
  returns it is ignored unless the source is unchanged ("latest result wins").
- Typing is never blocked. While compiling, the button reads "Compiling" with a spinner and is
  disabled; the editor stays editable.
- A compile takes about 1.8 s, so no progress bar: a spinner and the elapsed seconds.

| State (`?state=`) | Toolbar badge | Compile button | Editor | Problems | Status bar |
| --- | --- | --- | --- | --- | --- |
| `empty` | — | hidden | Empty state: what the playground does, Start from blank, Paste, drop a `.st` file, list of examples | "Nothing compiled yet…" | Not compiled |
| `idle` | Not compiled | enabled | Example loaded | "Not compiled yet…" | Not compiled |
| `typing` | Edited · compiles when you pause | enabled | Caret, previous markers dimmed | Stale | Edited after last compile |
| `compiling` | Compiling · 1.2 s | "Compiling", disabled | Editable, markers dimmed | Stale, "Typing is not blocked" | Compiling · strucpp 1.0.0 |
| `clean` | Compiled · 0 problems (success) | enabled | No markers | No problems | Compiled 10:14:07 · 1.8 s |
| `errors` | 2 errors · 1 warning (danger) | enabled | Markers, messages at line end | List | Failed 10:14:07 · 1.9 s |
| `warnings` | Compiled · 1 warning (warning) | enabled | Warning marker | List + note | Compiled … |
| `eof` | 1 error | enabled | "End of file" row after the last line | Located "End of file" + note | Failed … |
| `ratelimited` | Compile limit · 24 s (warning) | "Compile in 24 s", disabled; auto off | Previous markers dimmed | Banner with countdown | Paused: compile limit |
| `unavailable` | Compiler unavailable (danger) | enabled (Retry) | Previous markers dimmed | ErrorState 503 | Compile failed: 503 |
| `timeout` | Timed out after 10 s (danger) | enabled | Previous markers dimmed | ErrorState 504 | Compile failed: 504 |
| `offline` | Offline (danger) | disabled; auto off | Banner: keep editing, edits kept in this browser | Previous list with time | Offline · edits kept in this browser |
| `readonly` | — (Read-only badge) | "Edit a copy" (primary) | Example, read-only banner | "Examples are not compiled until you edit a copy." | Example · read-only |
| `diff` | Compiled · 0 problems | enabled | "Changes vs example" diff | No problems | Compiled … |

**Compiler version.** In three places, each for a reason: the status bar (always visible), the
Problems header next to each result (which compiler produced *this* result), and the Compiler tab
(name, version, image, runtime version from `GET /v1/toolchain/info`, which works even when Docker
is down).

**Scratch file.** Kept in `localStorage` (wrapped in try/catch) so a reload or going offline loses
nothing. Examples are fixtures shipped with the web app; they open read-only.

## 7. Keyboard

| Keys (Windows/Linux; Cmd on macOS) | Where | Action |
| --- | --- | --- |
| `Ctrl B`, `F7` | Editor, playground | Compile now |
| `F8` / `Shift F8` | Editor | Next / previous problem |
| `Ctrl Shift M` | Anywhere in the editor column | Focus the problems list |
| `F6` / `Shift F6` | Workspace | Move focus to the next / previous pane: stage bar → spec → program → evidence → agent |
| `Ctrl Shift 1` / `2` / `3` | Workspace | Collapse or expand the left pane / the evidence dock / the right pane (Ctrl on macOS too: `⌘ Shift 3` and `4` are the system's screenshot keys) |
| `Alt Shift 1` / `2` / `3` / `4` | Program pane | ST / Changes / Spec (F5) / Ladder (F6) |
| `Ctrl G` | Editor | Go to line |
| `Ctrl Space` | Editor | Snippets and completion (snippets in F1; tag completion deferred) |
| `Ctrl Enter` | Composer | Send to the agent |
| Arrow keys, `Enter` | Trees, problems, assertions | Move, open |
| `Esc` | Dialogs, popovers; dock | Close; from the dock, return to the editor |
| `Space` | Playback controls, trace | Play / pause (§11) |
| `←` / `→`, `Shift ←` / `Shift →` | Trace, time slider | Cursor one step / one second |
| `Home` / `End` | Trace, time slider | Cursor to start / end |
| `+` / `−` / `0` | Trace | Zoom in / out around the cursor / fit the whole trace |
| `?` (when not typing) | Anywhere | Keyboard shortcuts sheet |

No shortcuts for confirm spec, approve, deploy or anything that touches hardware. Every shortcut is
listed in the sheet and in each button's tooltip. Browser-reserved keys (`Ctrl W/T/N/J/L`) are not
used. Check `Alt Shift` digits on macOS keyboard layouts during F4.

## 8. Focus order and accessibility

1. Skip link ("Skip to main content", target: the program pane).
2. Header: product, breadcrumb, usage, connection (status only), theme, account.
3. Nav rail.
4. Stage bar: reachable stages, then the stage action buttons, safe action first ("Edit spec"
   before "Confirm spec v2"; "Request changes" before "Approve").
5. Spec pane: filter, tree (one tab stop, arrows inside).
6. Program pane: toolbar controls left to right, then the editor.
7. Evidence dock: tabs (one tab stop, arrows inside), then the active panel.
8. Agent pane: log (links and buttons inside blocks), then the composer.
9. Status bar items that open details.

- Live regions: compile results and run-stage changes are announced politely ("Compiled with
  2 errors and 1 warning", "Round 3 passed: 9 of 9 assertions"); a failed verification is
  announced assertively once.
- Every state has an icon shape and words: octagon for errors and failure, triangle for warnings
  and faults, circle-check for passed, arrow for "needs you", lock for locked, lightning plus "on"
  for energised.
- Monaco's screen-reader mode is turned on when the OS reports a screen reader; the problems list
  is the accessible equivalent of the markers, and the assertion table and plant label text are the
  equivalents of the trace and P&ID.
- Reduced motion: spinners stop and become static icons; no other animation is used.
- Contrast: every new colour pair in §9 passes WCAG AA on `panel`, `sunken` and both diff tints, in
  both themes (checked; lowest is 4.9:1).

## 9. Changes to MASTER.md

Approved by Haneef on 2026-12-17 and applied to `MASTER.md`, `globals.css` and the contrast test
(`src/app/tokens.test.ts`) together.

### 9.1 Add a quiet syntax palette (new tokens)

| Token | Light | Dark | Use | Contrast on panel (light / dark) |
| --- | --- | --- | --- | --- |
| `syn-type` | `#3f5d78` | `#9db4c9` | Types and standard FBs | 6.5 / 7.7 |
| `syn-literal` | `#7d5a1e` | `#d0ad78` | Numbers, booleans, time literals, strings | 5.9 / 7.8 |

Why: MASTER.md reserves red, amber, green, blue and magenta for meaning, and the accent for
actions. Conventional IDE themes use exactly those hues for keywords and comments, which would make
an error marker and a keyword look alike. A low-chroma steel and bronze, plus weight and italics,
keeps code readable without spending meaning colours. Rule to add: "Syntax highlighting uses only
`fg`, `fg-muted`, `syn-type` and `syn-literal`, with weight and italic."

### 9.2 Diff line tints (aliases, no new colours)

`--diff-add: var(--success-surface)` and `--diff-del: var(--danger-surface)`, always with a `+` or
`−` glyph in the gutter and the hunk summary in text ("+10 −2 lines"). Why: added and removed lines
in green and red are a convention every engineer reads instantly, and the glyphs carry the meaning
without colour. They only appear inside a view labelled "Changes", so they cannot be confused with
pass and fail. (A neutral alternative, `sunken` with glyphs only, was considered and not chosen.)

### 9.3 New shared components

Add to §8 of MASTER.md: `StageBar` (§5.1), `StatusBar` (§5.8), `EvidenceDock` (§5.5) and
`AgentLog` (§5.6), with the states above. Add "The workspace has one fixed shape; stages change
focus, not layout" to the shell section.

### 9.4 Small clarifications

- Direct addresses in code use the engraved-plate style (`sunken` plus a border), the inline form of
  the tag chip.
- The trace failure window is a flat `danger-surface` tint with a `danger` edge (no hatching).
- Monospace code size in the editor is 12.5 px / 19 px (between `code-md` and `body-md`), which
  suits Monaco's integer line height.

## 10. Decisions (2026-12-17)

Haneef approved every recommendation in the review of draft 1:

| Question | Decision |
| --- | --- |
| Diff colours | Green and red tints (`--diff-add`, `--diff-del`), always with `+` / `−` glyphs, only inside a view labelled "Changes" |
| Syntax colours | The quiet palette: `syn-type` (steel) and `syn-literal` (bronze), plus weight and italic |
| Plant view | Beside the trace in the evidence dock's "Trace & plant" tab |
| Pane sides | Spec on the left, agent on the right |
| Ladder tab | Hidden until F6 builds the ladder view (unavailable actions are not offered) |

The mockups and screenshots here show these decisions; earlier drafts are not kept.

## 11. F2 in detail: `/plants`

**Status:** Approved by Haneef, 2026-12-17, with the fixes in §11.9 applied. Mockup: `mockups/plants.html`
(screenshots `screenshots/plants-*.webp`). It is drawn from the real `plants.v1` responses and
reference traces of `tank-fill-drain`. Everything here traces to the F2 roadmap scope,
[`plants.md`](../specs/plants.md), [`plant-format.md`](../specs/plant-format.md) and
[`trace-format.md`](../specs/trace-format.md); where it adds behaviour, the spec is named.

The plant screens are where engineers learn a plant before they verify against it, and the parts
are the same ones F4 reuses in the evidence dock: `PlantView`, `TraceViewer` and `PlaybackControls`
are built once, and the dock's "Trace & plant" tab composes them.

### 11.1 Mockup parameters

| Parameter | Values |
| --- | --- |
| `screen` | `catalogue`, `catalogue-loading`, `catalogue-error`, `catalogue-empty`, `detail` (default), `detail-loading`, `notfound` |
| `scenario` | `normal` (default), `stuck-high-switch`, `estop-mid-fill`, `sensor-failure` |
| `t` | Cursor time in seconds (each scenario has a telling default) |
| `tab` | `io` (default), `scenarios`, `assertions` |
| `zoom=1`, `playing=1`, `offline=1`, `trace=error` | Zoomed view around the cursor; playing; offline with cached data; trace failed to load |

### 11.2 Catalogue: `/plants`

A page title and one sentence, then a table (not cards): plant name and id, description, I/O
count, scenarios with their lengths (mono ids), version hash (short, full on hover). A row opens the
plant. Rows have hover and focus styles only: the catalogue has no selected state. The catalogue response carries no fault list, so fault cases are marked on the detail page,
not here.

| State | Shown |
| --- | --- |
| Loading | Three skeleton rows in the table's shape |
| Error | `ErrorState`: what happened, code, copyable request id, Retry (network and 5xx are retryable) |
| Empty | "No plants loaded", that the API loads them from `plants/` at start-up, and how to add one |
| Offline | The cached list with the offline indicator in the header and status bar; `ErrorState` if nothing is cached |

### 11.3 Plant detail: `/plants/[id]?scenario=<id>`

Top to bottom, at 1440 × 900:

1. **Plant header** (56): name, id, version hash chip; description clamped to two lines; on the
   right the provenance of the trace being played (golden program hash, compiler, runtime and
   simulator versions, from `trace.provenance`).
2. **Playback bar** (40): scenario select (fault cases carry the warning triangle), to start,
   play/pause (the one primary button on the page), previous and next step, speed (0.25×, 0.5×,
   1×, 2×, 4×), the time slider with fault edges marked on its track, "t / duration s", and the
   recorded result of the golden program: a "Golden passed" badge (success; `danger` "Golden
   failed" otherwise) followed by the tally in words, "7 passed · 2 not triggered" (failed first
   when there are any). Rules with no checks are never counted as passed. At ≤ 1360 the tally
   moves into the badge's tooltip and accessible name, and the time slider shrinks to 96 px
   before anything else. The scenario is in the URL, so a link opens the same run.
3. **Plant and trace** (400): `PlantView` (520 wide; 440 at ≤ 1360) beside `TraceViewer`.
4. **Tabs** (rest): **I/O map**, **Scenarios and faults**, **Assertions**, each with a count.
5. **Status bar**: connection, playing or paused with scenario and cursor time, `plants.v1`, plant
   id and version, compiler, runtime.

The cursor is the one shared state: plant, trace rows, I/O table values and the status bar all
show the sample at the cursor. Playback moves the cursor at the chosen speed; scrubbing or arrow
keys move it by hand and pause playback.

| State | Shown |
| --- | --- |
| Loading | Skeletons in the header, bar, plant and ten trace rows |
| Plant not found (404) | `ErrorState` "No plant called `x`", code and request id, "All plants" (not retryable) |
| Scenario not found (404) | The plant loads; the trace area shows `ErrorState` with the scenario list to pick from |
| Trace failed | The definition and tabs stay; the trace area shows `ErrorState` with Retry |
| Offline | Banner: the plant and this scenario's trace are kept in the browser and still play; other scenarios need the API |

### 11.4 `PlantView`

Drawn from `definition.diagram`: items at their `x`, `y` in the declared canvas, `pipe` links as
solid orthogonal lines, `signal` links dashed. One symbol per diagram symbol in
`plant.schema.json`; each shows its state as shape or fill **and** words:

| Symbol | State shown |
| --- | --- |
| `tank` | Liquid fill (`sunken`) to the level, "57.6 %" and litres inside the top; level-switch set points as ticks with their %; overflow: `danger` outline and "100 % · overflow" |
| `valve` | Open: `energised` outline and fill, "open · 6.0 L/s"; travelling: "opening 40 %"; closed: neutral, "closed" |
| `settling_tank` | As `tank`, with its turbidity ("136 NTU") at mid-height |
| `pump`, `motor`, `air_pump` | Running: `energised`, "running · 8.0 L/s"; otherwise "off". The air pump uses the compressor symbol |
| `level_switch` | Its tag in the plate; "LS high · reads FALSE" (what the PLC reads) |
| `level_sensor` | "LT"; the reading in % |
| `turbidity_sensor` | "AT" in a circle; the reading in NTU |
| `pushbutton` | Pressed: heavier outline and `sunken` fill, "pressed"; "released". A normally closed button is pressed when its input reads FALSE. Label and state to the right of the symbol |
| `selector` | Its value, "TRUE" or "FALSE". Label and state to the right |
| `estop` | Pressed: `danger` ring and "PRESSED"; "released". Active-low wiring is read from the I/O map. Label and state to the right |
| `lamp` | On: `energised`, "on"; "off" |

**Faults.** A device whose input, component or E-stop is the target of a fault active at the cursor
gets a dashed `warning` frame around the symbol (switches and sensors: around the symbol, its
label and the fault text), with "FAULT INJECTED" and what the fault does written below its labels, never across
another device's text ("stuck at FALSE", "wire
break, reads 0 %" in the point's own unit, "jammed", "pressed by the scenario"). When the faulted signal names an
`actual_signal` (`trace-format.md` §7) and it differs, the frame adds "should read TRUE". The panel
header counts faults active at the cursor.

**Text equivalent.** The SVG has `role="img"` and an accessible name listing every device and its
state at the cursor, faults included. No animation: flow is shown by the `energised` device and
the flow figure, so reduced motion changes nothing here.

### 11.5 `TraceViewer`

- Two event lanes on top: **Faults** (a dashed `warning` band from `fault_on` to `fault_off`, or
  to the end, labelled with the fault id) and **Operator** (a tick and the tag at each press or set).
- Then signals in trace order, grouped **Inputs and outputs** and **Plant state**, with sticky
  group headers. Each row: tag chip with IEC address (tag only at ≤ 1360; plant state names in
  mono `fg-muted`), the **value at the cursor** (mono, tabular; INT with scale shows raw and
  engineering value), and the waveform.
- BOOL as steps. Outputs draw their TRUE runs with an `energised` top edge and a light
  `energised-surface` fill; FALSE stays neutral. INT and REAL as lines over their range (scale from
  the I/O map, 0–100 for %, capacity for litres, otherwise the trace's own range).
- A faulted signal shows the warning icon on its chip. If it names an `actual_signal`, that signal
  is drawn in the same row as a dashed `fg-muted` line, the header legend shows "– – should have
  read", and the row's accessible description says so. Nothing is drawn for faults without one.
- Assertion failure windows (`assertions[].failures`) as a flat `danger-surface` tint with a
  `danger` edge (§9.4). Golden traces all pass, so F2 shows none; F4 reuses this.
- The cursor's time chip sits on the axis and hides the tick label under it.
- Cursor: a vertical line through every row and its time in a chip on the axis. Time axis in
  seconds. Zoom in, out and fit; view range shown in the header. Long traces are decimated to the
  pixel width (minimum and maximum per pixel, every BOOL edge kept), and rows are virtualised.
- Keyboard: the plot is one tab stop; arrows move the cursor (§7), `+` `−` `0` zoom.
- One data interface for playback and live runs: the viewer reads from a trace store that is
  filled once from a `trace.v1` document or appended in chunks of the same signal entries (F4).
  Live mode keeps the cursor on the newest sample until the user moves it.

### 11.6 Tabs

- **I/O map**: tag chip, type, direction, Modbus table, address and function code, role (operator,
  operator normally closed, plant, E-stop normally closed, actuator, indicator), scale, description, and the value at the cursor;
  a faulted row has a `warning` edge and a "FAULT INJECTED" badge. Cells never wrap; the
  description truncates first, with its full text on hover.
- **Scenarios and faults**: scenarios (id, what happens, where it starts if that is not
  the plant's rest state, length, fault badges, operator actions
  with times, Play) and faults (id, type, target, effect, when, scenarios using it).
- **Assertions**: plant assertions (id, rule, expression, scenarios, result in the selected
  scenario, checks), then **Fixed safety rules** with a lock and "Applied to every run · cannot be
  edited or removed", each with the expression evaluated for the selected scenario
  (`safety_rules[].expressions`). Results come from the trace:

  | Result in the trace | Badge |
  | --- | --- |
  | `failed` | `danger` "Failed" with octagon |
  | `passed` with `checks` ≥ 1 | `success` "Passed" with check |
  | `passed` with `checks` = 0 | Neutral outline "Not triggered" with a dashed circle; tooltip: the rule's trigger never happened in this scenario, so it was not exercised |
  | No result (rule limited to other scenarios) | Neutral "Not in this scenario" |

  A rule that was never exercised proves nothing, so it is never shown in green or counted as
  passed. Expressions stay on one line and truncate, with the full text on hover. Interlocks are
  listed under the table with their reasons.

### 11.7 Layout at 1024

The same order. Plant panel 440, trace name column 104 (tag only), value column 64; the header's
sample count is hidden. The time slider shrinks first.

### 11.8 What F2 does not show

No editing of plants or layouts (B10/F10), no running of programs (F4), no draft label (no
generated code is shown; golden programs are reference programs).

### 11.9 Decisions (2026-12-17)

| Question | Decision |
| --- | --- |
| Time axis | Seconds of trace time. Plant time is not faked with a display scale: relabelling the seconds would contradict the shortened timer presets in the code. Backend Candidate: the simulator runs real presets faster than real time, and then the axis shows plant time honestly |
| Conveyor symbol | Deferred until a conveyor component and diagram symbol are in `plant.schema.json` |
| Fault ghost | Built, from `actual_signal` only (`trace-format.md` §7), labelled "should have read" |
| Screen design | This section and the mockup, approved 17 Dec with five fixes (applied): "Not triggered" instead of a green pass for 0 checks, the playback bar at 1024, no wrapping in the I/O table, E-stop fault frame, plant time recorded as a backend Candidate |

## 12. F3 in detail: accounts, organisations and projects

**Status:** Direction approved by Haneef, 2026-12-18 (written before the screens, built from the
existing tokens and components only; reviewed on screenshots at 1440 and 1024 when F3 closes). No
mockup. Everything here traces to the F3 roadmap scope, [`auth.md`](../specs/auth.md),
[`organizations.md`](../specs/organizations.md), [`projects.md`](../specs/projects.md) and the
[session policy](../specs/session-policy.md); where it adds behaviour, the spec is named.

### 12.1 Routes and who sees them

| Route | Signed out | Signed in |
| --- | --- | --- |
| `/` | Landing (§12.2) | Goes to `/projects` |
| `/sign-in`, `/sign-up`, `/forgot-password` | The form | Goes to `/projects` (or the `next` path) |
| `/verify-email`, `/reset-password`, `/invitations/accept`, `/mfa-reset`, `/mfa-reset/cancel` | Token pages (§12.4) | Same |
| `/projects`, `/projects/[id]`, `/settings`, `/settings/organization`, `/playground` | Goes to `/sign-in?next=<path>` | The screen |
| `/plants`, `/plants/[id]` | Public (the plants API is public) | Same, with the account menu |

`next` is accepted only as a path on this origin that starts with a single `/`; anything else
falls back to `/projects`. Redirects happen before render when the browser has no session cookie,
and again whenever any API call answers `401 unauthorized` (the session expired or was revoked):
the client clears its state (§12.10) and goes to `/sign-in?next=<where the user was>`, with the
note "Your session ended. Sign in again to continue."

### 12.2 Landing `/`

Redesigned and approved by Haneef on 20 Dec 2026 (the interactive design was reviewed section by
section). It replaces the earlier single-column page: the landing is the product's public front
page, so it may use a larger type scale, more space and rounder shapes than the app (MASTER.md §12),
while keeping the same tokens, fonts, logo, colour meanings and voice. It stays honest: no claim
the product does not make elsewhere, "verified" never "proven", and the safety position in full.

Signed-in visitors still go straight to `/projects` (§12.1). The page has its own header (mark and
"Zoralogic", in-page links How it works · What you get · FAQ, Reference plants, theme, **Sign in**,
**Create account**). Below 1024 px the links move to a second row; on phones the header is one row
with the mark, theme and **Sign in**, since the hero and footer carry the other links. Then seven
sections:

1. **Hero.** A short teal line ("AI PLC programming, verified in simulation"), the headline "PLC
   code, verified before it runs." (second half in `primary`), one sentence ("Describe your
   process. Get Structured Text checked against a simulated plant, faults included."), **Browse
   the plants** (`/plants`) and **Get started** (`/sign-up`), and "No hardware needed · Reference
   plants open without an account". Below it, the run walkthrough: an illustrated, looping
   six-step run of the workspace (§3) on the motor start-stop plant (describe, confirm the spec,
   generate and compile, a fault fails A5, the agent repairs, all checks pass), with play/pause
   and a step bar. With reduced motion it starts paused on the last step. It is a drawing, not a
   recording; replace it with a screen recording once the run workspace (F4–F5) ships.
2. **Why.** "A chat tool can write PLC code. It can't tell you whether it works." Two cards for
   the same request: a chat tool's code ("Never compiled. Never run.") and Zoralogic's version 2
   with its evidence (compiled, 3 scenarios, 2 faults injected, 6 of 6 checks passed).
3. **How it works.** Five short steps in one row: Describe, Confirm the spec (needs you),
   Generate, Verify (with the repair loop, "up to ~5 rounds"), Approve and deploy (needs you).
4. **What you get.** Four one-line points beside a picture of a sentence turning into a spec
   (inputs and outputs as tag chips, the 2 s timer, the E-stop interlock), with a static "Needs
   you" tag. Nothing on the page looks clickable unless it is.
5. **Works with your tools.** IEC 61131-3 Structured Text, PLCopen XML, CODESYS import, OpenPLC
   runtime.
6. **FAQ.** Six questions in `<details>`: whether code goes straight to the PLC, what "verified"
   means, whether the agent can change safety rules, what happens if it cannot pass, which
   controllers, whether hardware is needed.
7. **Closing.** "Write your first program." on a `primary` block with **Get started** and
   **Browse the plants**; then a footer with the draft and safety line.

**"Coming soon" labels** (22 Dec 2026). The page describes the whole product, so whatever a visitor
cannot use yet carries a neutral "Coming soon" label or says so in its sentence. The phase that
ships a feature removes its labels, in `components/landing/landing.tsx` and its test:

| Phase | Labels it removes |
| --- | --- |
| F5 (done 23 Dec, with F6) | Hero line on the agent; the agent's repair in the comparison; steps Describe, Confirm the spec and Generate; the repair loop in Verify; "A spec you confirm"; the FAQ answer on a program that cannot pass. It also restores the full page description in `app/page.tsx` |
| F6 (done) | "Ladder and Structured Text". Its export wording is gone and does not come back: only Structured Text is exported. Step Generate names the ladder |
| F8 (done) | PLCopen XML, and export in the FAQ answer on controllers. Adds the export line, which says Structured Text only, never the ladder (`export.v1` §7) |
| B8 item 3 | CODESYS import. Its label stays until the [import log](../evaluation/codesys-import.md) says that the test passed (corrected in F8: no text may claim it before) |
| F9 | Step Approve and deploy; "A person approves every deploy"; deployment in the FAQ answer on controllers |

### 12.3 Sign-in, sign-up and forgot-password

A single 400 px `panel` card with a 1 px `border`, top-aligned 15 vh from the top of `canvas`, under
the same header as the landing. Title (`text-headline-md`), one line of help, the form, then the
secondary links. One primary button per form, full width.

| Screen | Fields (`autocomplete`) | Primary | Links |
| --- | --- | --- | --- |
| Sign in | Email (`email`), Password (`current-password`) | Sign in | Forgot password? · Create an account |
| Sign in, step 2 (`mfa_required`) | Authentication code (`one-time-code`, `inputmode=numeric`, 6 digits) or, after "Use a recovery code", Recovery code (`one-time-code`, text) | Verify | Use a recovery code / Use your authenticator app · Start again |
| Create account | Display name (`name`), Email (`email`), Password (`new-password`) | Create account | Already have an account? Sign in |
| Forgot password | Email (`email`) | Send reset link | Back to sign in |

- **Password fields** are `type=password` with a "Show" toggle button (accessible name "Show
  password" / "Hide password", `aria-pressed`); paste and password managers are never blocked
  (ASVS V6.2.6, V6.2.7). Sign-up shows the rule in help text: "At least 8 characters. Common
  passwords are refused." No strength meter and no composition rules (auth.md §4).
- **Errors.** Field errors from `422` `details` sit under the field (`danger-text`, octagon icon,
  `aria-describedby`), focus moves to the first invalid field. `invalid_credentials` appears as a
  form-level `danger` alert with the API's message ("Email or password is incorrect."). `429` shows
  a `warning` alert "Too many attempts. Try again in 30 s." with a live countdown from `Retry-After`;
  the button is disabled until it reaches zero. Network and 5xx errors use `ErrorState` inline
  (code, request id).
- **After sign-up** the card changes to "Check your email": the address, that a verification link
  was sent and is valid for 24 hours, and "Sign in" (the API does not sign the user in, auth.md
  §7.1). The same text is shown whether the address was new or not (auth.md §6).
- **After forgot-password**: "If an account uses this address, a reset link is on its way. It is
  valid for 30 minutes." whatever the answer.
- The MFA step keeps the email visible as text, and "Start again" returns to step 1. An expired
  challenge (`401` on step 2 after 5 minutes or five wrong codes) shows the API's own message
  ("The sign-in has expired. Sign in again.") above the field, with "Start again" below.

- A beta link opens sign-up with the token in the fragment. Clear the fragment as in §12.4,
  prompt for the invited address and send the token with registration. Email verification
  still follows. See [auth.v1 §13](../specs/auth.md).

### 12.4 Token pages

`/verify-email`, `/reset-password`, `/invitations/accept`, `/mfa-reset` and `/mfa-reset/cancel` read `#token=…` from the fragment, then
remove the fragment from the address bar (`history.replaceState`), so it is not left in history or
copied by accident. Same card as §12.3.

| Page | Flow | Result |
| --- | --- | --- |
| Verify email | Posts the token on load (one attempt), spinner "Verifying your email…" | "Email verified." with "Go to projects" (signed in) or "Sign in" |
| Reset password | New password (`new-password`) + Set new password | "Password changed. Every session was signed out." with "Sign in" |
| Recover two-step verification | Confirm the current password and explain the 24-hour wait | Recovery scheduled, with instructions to check email for a cancellation link |
| Cancel two-step recovery | Explicit Cancel recovery button | Recovery cancelled, authenticator and recovery codes retained |
| Accept invitation | Signed out: "Sign in or create an account with the invited address to accept." The token is kept in `sessionStorage` for this tab only and cleared after use or on sign-out. Signed in but unverified: "Verify your email first" with Resend. Signed in and verified: shows "Accept invitation" | "You joined <organisation>." Then the organisation becomes active and the user goes to `/projects` |

A missing token or `400 invalid_token` shows one message for every cause: "This link is invalid or
has expired." with the way to get a new one (resend verification from Settings, request a new reset
link, ask for a new invitation).

### 12.5 Header, navigation and banner (every signed-in screen)

- **Header (40 px)**: mark · breadcrumb · `ml-auto` · organisation switcher · API status · theme ·
  account menu.
- **Organisation switcher**: a `ghost` button with the organisation's name and a chevron, and
  "Personal" or the caller's role as a small `outline` badge. The menu lists every membership (role
  shown, current one with a check), then "Create team organisation…" and "Organisation settings".
  Choosing one calls `PUT /v1/me/active-organization`, refetches `me` and every project query, and
  goes to `/projects` if the user was inside a project (projects belong to one organisation).
- **Account menu**: a 28 px circle with initials (`sunken`, `border`), accessible name "Account:
  <display name>". The menu shows the name and email, then Settings, then **Sign out** (always
  present: ASVS V7.4.4). If the playground has unsaved scratch work, sign-out first asks "Sign out
  and discard the playground draft?" (Cancel focused first).
- **Nav rail**: Projects, Playground, Plants, Settings (and Workbench in development). The old
  "Workspace" item goes; the workspace is a project (`/projects/[id]`, F4).
- **Unverified email banner** (32 px, `action-surface`, arrow icon): "Verify your email address to
  invite people and, from B4, to start runs. We sent a link to <email>." with "Resend link"
  (`429` → "You can request another link in 41 min."). Shown under the header until verified.

### 12.6 `/projects`

Page title "Projects" and one line ("Projects in <organisation>. Each holds a process description,
its I/O spec, its programs and their runs."), then a toolbar row: search field (`type=search`,
"Filter by name", 250 ms debounce, `q`), a two-state segmented control **Active | Archived**, and
**New project** (primary) at the right. The filter and status live in the URL (`?q=&status=`).

Table (not cards), newest first: **Name** (link, `text-title-sm`) with the description under it in
`fg-muted` (one line, ellipsis, full on hover), **Updated** (relative time, absolute on hover,
right-aligned), **Created** (date), and an actions column with a `ghost` icon button "More actions
for <name>" opening: Rename, Archive (or Restore). "Load more" appears when `next_cursor` is set.

- **Rename** turns the name cell into an input (Enter saves, Esc cancels). The new name shows at
  once; if the API refuses, the old name comes back and a toast says why (`409`: "This project is
  archived. Restore it to edit."). Same rules for the description on the overview.
- **Archive** needs no confirmation (nothing is deleted and Restore undoes it); the toast offers
  "Undo". The row leaves the Active list.
- **New project**: dialog with Name (required, 1–120) and Description (optional, up to 2000, with a
  counter after 1800), Create; on success, go to the new project.

| State | Shown |
| --- | --- |
| Loading | Five skeleton rows in the table's shape |
| Empty, new user | `EmptyState` "No projects yet" — "A project holds one process: its description, its confirmed I/O spec, its programs and their verification runs." — with **New project** |
| Empty archived | "No archived projects." |
| No match | "No projects match "<q>"." with "Clear filter" |
| Error | `ErrorState` with Retry when retryable |
| Offline | Cached list, offline indicator; actions disabled with the reason in their tooltip |

### 12.7 `/projects/[id]`

The project's shell until F4 adds the workspace (replaced in F4 by §13; the not-found screen below stays). Breadcrumb "Projects / <name>". A header block:
name (`text-headline-lg`), **Archived** badge (`warning`, archive icon) when archived, description,
"Created <date> (by you, when you created it) · Updated <relative>", and the actions Rename, Edit
description, Archive or Restore. An archived project is read-only: the edit actions are not
offered, and a banner says "Archived projects are read-only. Restore it to edit."

Below, one `panel` section "What happens here" explaining the stages that arrive in F4–F5 (describe,
spec, program, runs) as plain text. No disabled tabs and no fake data: tabs appear with the phases
that build them.

**Not found.** `404` from `GET /v1/projects/{id}` shows a full-pane `EmptyState` "Project not found"
— "It does not exist, or it belongs to an organisation you are not working in. If it is in another
of your organisations, switch to it first." — with "Back to projects". The same screen for every
cause (organisations.md §2: tenancy answers `404`, never `403`).

### 12.8 `/settings`

Left: a 200 px section list (Account, Security, Sessions, Usage, Organisation → `/settings/
organization`), each an anchor; right: sections stacked, max 720 px, each a `panel` with a 32 px
header.

- **Account**: Display name (Save), Email (read only) with Verified (`success`, check) or Not
  verified (`warning`, triangle) plus "Resend link".
- **Security**
  - *Password*: Current password, New password, Change password. On success: "Password changed.
    Your other sessions were signed out." (auth.md §7.3 revokes them; this is the V7.4.3 notice).
  - *Two-step verification*: Off: "Add an authenticator app" → step-up if needed → the setup panel:
    a QR code drawn in the page (SVG with the light theme's `fg` on `panel` in both themes, because
    scanners expect dark modules on a light ground; no external QR service), the secret in
    mono groups of four with Copy, "Code from the app" (`one-time-code`), Turn on. Then the recovery
    codes, shown once: a mono two-column list, Copy all, Download `.txt`, and "I have saved these
    codes" to close; closing first warns that they will not be shown again. On: "On. Sign-in asks for a code
    from your authenticator app.", recovery codes remaining (`warning` under 3), "Create new recovery codes", "Turn
    off" (`destructive` outline; Cancel focused first). After turning it on or off: "Sign out your
    other sessions too?" with **Sign out other sessions** (V7.4.3).
- **Sessions**: table of active sessions: device (parsed from the user agent to "Firefox on
  Windows", full string on hover), IP (mono), signed in, last active, expires; "This session" badge
  on the current one. Each other row has "Sign out" (step-up); the section header has "Sign out
  all other sessions" (step-up). Signing out the current row is the same as Sign out.
- **Usage**: "Usage and limits arrive with runs (B4) and the agent (B5)." Nothing else.

### 12.9 `/settings/organization`

Works on the active organisation. Title "<organisation>" with its kind ("Personal organisation" or
"Team organisation") and the caller's role.

- **Personal organisation**: "Personal organisations have one member: you. Create a team
  organisation to work with others." with **Create team organisation**. Rename and invitations are
  not offered (API `409`).
- **Team: name** (owner, admin): inline rename.
- **Members** table: name, email, role, joined. Role is a select for those the caller may change
  (organisations.md §2: admin changes member ↔ admin; only an owner grants or removes owner); the
  action menu offers Remove for those the caller may remove. The caller's own row offers **Leave
  organisation** (alert dialog; Cancel focused first). Last-owner `409` → "An organisation needs at
  least one owner. Make someone else an owner first."
- **Invitations** (owner, admin): "Invite" form (email, role select limited to roles the caller may
  grant), the pending list (email, role, sent, expires) with Revoke. `409` duplicate → "There is
  already a pending invitation for this address. Revoke it to send a new one."; unverified inviter →
  `email_not_verified` text from the API.
- Members see the members list only; nothing they cannot do is offered. Every server denial still
  shows its message (frontend rule 4).

### 12.10 Step-up and sign-out

- **Step-up dialog** (`dialog`, not `alertdialog`): title "Confirm it's you", text "For your
  security, enter your password to continue. This lasts 10 minutes." Password field
  (`current-password`), or, with MFA on, a choice between "Authentication code" and "Password".
  Buttons: Cancel (initial focus), Confirm. On success the original action runs once more; if it
  fails again the error shows on the screen that started it. Triggered by `403
  reauthentication_required`, and from B9 by `403 mfa_required`, which offers no password: the
  choice is "Authentication code" or "Recovery code", with the text "This needs a code, not your
  password. It lasts 10 minutes."
- **What sign-out clears.** The TanStack Query cache and the playground's scratch drafts; any
  pending invitation token in `sessionStorage`. Kept: the theme and UI layout flags (no user
  content). The same clearing happens when the sign-out call fails, when any call answers `401`,
  and in every other open tab (a `BroadcastChannel` message). Recorded in auth.md §12.

### 12.11 Keyboard and focus

- Each form: fields in visual order, then the primary button, then the links. Enter submits. The
  first field is focused on load on sign-in, sign-up and forgot-password only.
- Project table: one tab stop per row link and per action button; the actions menu opens with
  Enter or Space and arrows move inside. `/` focuses the project filter when not typing.
- Every dialog traps focus, Esc closes, focus returns to the button that opened it.
- Toasts are polite live regions; form alerts are `role=alert`.

### 12.12 What F3 does not show

Usage numbers (B4/B5), project deletion (Candidate), Google sign-in and passkeys (Deferred), a
"shared computer" sign-in option (session policy Candidate), project tabs before their phases.

## 13. F4 in detail: the run workspace (manual verification)

**Status:** Approved by Haneef on 18 Dec, before any F4 screen was built. Written before the screens from the existing tokens and
components only, like §12; no new mockup. Everything here traces to the F4 roadmap scope,
[`runs.md`](../specs/runs.md) (including §1a, program drafts, added for F4),
[`run-events.md`](../specs/run-events.md), [`auth.md`](../specs/auth.md) §12 and the decisions
Haneef took on 18 Dec at the start of F4:

| Question | Decision (18 Dec) |
| --- | --- |
| Layout | The §3 shape. The 17 Dec decisions (§10: spec left, agent right, plant beside the trace in the dock) supersede the roadmap's F4 scope line and `ai-plc-ui` §5.1, both corrected |
| Right pane in F4 | **Runs** (the current run and the history). In F5 it becomes the Agent pane and the history moves behind its header's "Run history" button, as the workspace mockup shows |
| Top bar in F4 | A **run bar**, not the stage bar: Run is the main action at the right end and Stop run takes its place while a run is active. F5 adds the workflow stages on its left without moving it |
| Run route | The workspace with the run pinned. Opening a run never overwrites the editor draft; leaving it returns to the draft |
| Run with unsaved edits | Run saves the editor as a version (the API reuses the latest when the hash is the same), then starts the run on it |
| Drafts | A server draft per user and project (`runs.v1` §1a) with Autosave (on by default), a local recovery copy in IndexedDB, and the unsaved-changes warning as the last guard |

### 13.1 Shape in F4

```text
┌ Header 40: Zoralogic  Projects / Motor start/stop ▾          Runs today 3 of 50 · API · theme · user ┐
├Rail┬ Run bar 44 ────────────────────────────────────────────────────────────────────────────────────┤
│    │ Plant [Motor start/stop ▾]  ✓Queued › ✓Compiling › ◉Simulating 2 of 3 › ○Evaluating › ○Result  01:12 / 03:40  [Stop run] │
│    ├ Program 264 ─────┬ Editor (flex) ───────────────────────────────┬ Runs 384 ────────────────────┤
│    │ Programs         │ ST │ Changes · v3 ▾ · Draft label · Saved 10:14 │ Current run                  │
│    │  v3 · v2 · v1    │ ──────────────────────────────────────────── │  v4 · Motor start/stop       │
│    │ Plant I/O        │ StEditor                                     │  scenarios with their state  │
│    │  inputs/outputs  ├ Evidence dock 236–300 ────────────────────────┤ History                     │
│    │ Assertions       │ Assertions │ Trace & plant │ Problems │ Run log │  outcome · vN · plant · time │
├────┴──────────────────┴──────────────────────────────────────────────┴──────────────────────────────┤
│ Status bar 24: connection · live run · run state · cursor · ST · size · compiler · runtime · plant (level) │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Pane sizes are §4's (the Runs pane takes the Agent pane's widths). The left pane is titled
**Program**, not Spec: there is no I/O spec until F5, so it shows what F4 has: the program's
versions, and the chosen plant's I/O and assertions from `plants.v1`. In F5 the spec tree takes its
place above them.

**Project actions.** The overview page of F3 goes; its actions move to a menu on the project's name
in the breadcrumb (`ghost` button with a chevron): Rename, Edit description, Archive or Restore,
and "About this project" (a dialog with the description and dates). An **archived** project opens
read-only: a 32 px `warning` banner "Archived projects are read-only. Restore it to edit or run.",
the editor in read-only mode, no Run, no Save; history, reports and traces stay readable. The
not-found screen of §12.7 is kept for `/projects/[id]` and every route below it.

### 13.2 Run bar (44 px)

Left to right: **Plant** select · `StageTimeline` · elapsed · the main action at the right end.

- **Plant select** lists the reference plants (`GET /v1/plants`). Default: the plant of the
  project's latest run, else none ("Choose a plant", and Run disabled with that reason). The choice
  is remembered per project in this browser (a UI preference). Disabled while a run is active.
  Plants with real process times are a group of their own (B9, `runs.v1` §12). They are for manual
  runs: the spec view does not offer them, and choosing one leaves the spec's plant as it is.
- **`StageTimeline`**: `Queued › Compiling › Simulating › Evaluating › Result`, an ordered list
  (`<ol aria-label="Run stages">`), one step per `runs.v1` status before the outcome:

  | Step state | Mark | Text |
  | --- | --- | --- |
  | Done | `fg` check | stage name |
  | Current | 2 px `primary` ring, spinner (static under reduced motion) | stage name plus detail: "position 2" (queued), "scenario 2 of 3" (simulating) |
  | Not reached | hollow circle, `fg-muted` | stage name |
  | Skipped | dash, `fg-muted` | "Simulating · not reached" when compilation failed |
  | Result | the outcome badge (§13.7) | "Passed", "Failed", "Cancelled", "Timed out", "Could not verify" |

  With no run to show, the timeline reads "No run yet" in `fg-muted`. On the run route it shows the
  pinned run; in the workspace, the active run, else the latest.
- **Elapsed**: `01:12 / 03:40` (mono, tabular): time since `started_at` against
  `time_limit_seconds`; while queued, time since `created_at`. A long run adds "about 42 min left"
  (from `estimated_seconds_left`).
- **Main action**, always at the right end:

  | Situation | Button |
  | --- | --- |
  | Ready | **Run** (primary, play icon). Tooltip: "Save the editor as a version and verify it against Motor start/stop (Ctrl Shift Enter)" |
  | Run requested (saving, posting) | "Starting…" disabled with spinner: one click is one run (idempotency key per click) |
  | Run active | **Stop run** (`outline`, square icon), tooltip "Stop this run (Ctrl .)" |
  | Stop requested | "Stopping…" disabled: the worker stops at its next step (`cancel_requested_at`) |
  | Not offered | Archived project: no button. Read-only run route of another version: Run still verifies the **draft**, with that wording |
  | Disabled, with the reason as visible text beside it and in the tooltip | No plant: "Choose a plant" · email not verified: "Verify your email to start runs" (links to the banner's resend) · concurrent limit: "A run is already active" · daily limit: "Daily limit reached · next run at 01:00" (`resets_at` in local time) · offline: "Offline" · editor empty: "Write a program first" |

  A `429` from `POST /v1/runs` shows the same reason from its `details` (`concurrent_runs` or
  `daily_runs`) and a `warning` toast; nothing is counted (`runs.md` §5). `403 email_not_verified`
  shows the verify reason. A compile is not required before Run: a program that does not compile
  ends `failed` / `compile_error` and its diagnostics appear in the report and the Problems tab.

### 13.3 Program pane (left)

Three groups, each with a count and collapsible (one tab stop, arrows inside):

- **Programs**: the project's versions, newest first (`GET …/programs`, Load more): `v3`, label
  (or "No label"), relative time, the first 8 hex of the hash (mono). Marks: "open" on the version
  shown in the editor, "draft from v3" on the draft's base. Selecting a version opens it read-only
  in the centre with "Open v2 to edit". If the draft has changes that are in no version, opening
  another version for editing asks: "Replace your draft with v2? Your draft has changes that are
  not saved as a version." with **Cancel** (initial focus), "Save draft as v5, then open v2" and
  "Replace draft". Empty: "No versions yet. Save or run your program to create v1."
- **Plant I/O**: the chosen plant's I/O from `plants.v1`, as in the plant view's I/O table: inputs,
  outputs, analog, each row a `TagChip` (tag and IEC address). Outputs that are on at the trace
  cursor are energised ("on"); a signal with an injected fault in the shown scenario shows the
  triangle and "fault". No plant chosen: "Choose a plant in the run bar to see its I/O."
- **Assertions**: the plant's assertions, then its fixed safety rules (lock icon and "Safety rule:
  fixed"; never editable, never hidden). Each row shows the result of the run on screen: circle-check
  "Passed", octagon "Failed in 1 of 3", hollow circle "Not run". Selecting a row opens the dock's
  Assertions tab on it (§13.6).
- Foot: "Plant: Motor start/stop · reference plant (level 3)" with the verification level of
  `runs.md` §6.

### 13.4 Editor (centre)

The F1 `StEditor` with the workspace toolbar (36 px), left to right: file name (`<project>.st`,
and "edited" when the editor differs from the draft's base version) · mode **ST | Changes**
(`Alt Shift 1` / `2`) · in Changes, "against v3 ▾" (any version) · **`DraftLabel`** (always) ·
**sync state** · compile badge · **Save version** (`Ctrl S`) · **Compile** (`Ctrl B`) · overflow.

When the centre pane is narrow the toolbar gives way in this order: button words (icons keep
their names and tooltips), then the compile badge, then the file name is cut short. The draft label,
the sync state and the overflow menu always stay. Below 640 px (750 in Changes) the toolbar takes a
second row; the centre can be as narrow as 480 with both side panes open.

**Sync state** (a `StatusBadge`, text always):

| State | Tone | Text |
| --- | --- | --- |
| Same as a version | neutral | "Saved as v3" |
| Saved to the server draft | neutral | "Draft saved 10:14" |
| Saving | neutral, busy | "Saving draft…" |
| Autosave off, or not yet sent | warning | "Only in this browser" |
| Offline | warning | "Offline · kept in this browser" |
| Conflict | danger | "Draft changed elsewhere" (opens §13.5's dialog) |
| Save refused (`413`, `409` archived) | danger | the API's message |

**Save version** opens a small popover: optional label (≤ 120 characters, counter after 100), Save.
The API returns the existing version when the source is unchanged; the toast then says "Already
saved as v3". **Overflow menu**: Autosave (checkbox, also in Settings), Discard draft (back to the
base version; `alertdialog`, Cancel focused), Open a `.st` file (F1's file reader, into the draft),
Keyboard shortcuts.

**Empty project.** The editor is empty and editable, with F1's empty-state text adapted: "Write
Structured Text, paste it or drop a `.st` file. Run verifies it against the plant you choose." No
example programs are offered in a project.

**Compile** behaves as in §6 (on demand and when paused, latest result wins); results go to the
Problems tab. Compiling is a check for the engineer; a run compiles again in its sandbox.

### 13.5 Drafts in the browser

- **Loading.** The editor opens, in order: the server draft; else the latest version; else empty.
  If this browser holds a newer local copy than the server draft (for example after a crash with
  Autosave on but the last change not sent), a banner above the code says "This browser has changes
  from 10:41 that were not saved to your draft." with **Compare**, **Restore** and **Discard**.
- **Autosave on** (default): about 1 s after typing stops, the editor `PUT`s the draft with the
  revision it last saw. One request at a time; a newer edit waits for it.
- **Autosave off**: nothing leaves the browser until Save version or Run. The sync state says "Only
  in this browser".
- **Local copy**: every change is written to IndexedDB under the user and project, whatever the
  setting, so a crash, a power cut or a dismissed warning loses nothing.
- **Conflict** (`409` with the server's copy): autosave pauses and a `dialog` "Your draft changed in
  another tab or device" shows the Changes view between the other copy (saved at 10:12) and yours,
  with "Use the other copy" and "Keep mine" (saves yours over it with the new revision), and Close
  (initial focus; the badge stays "Draft changed elsewhere" until resolved). Nothing is overwritten
  without this choice.
- **Leaving** the page with changes that are only in this browser triggers the browser's
  unsaved-changes warning (`beforeunload`). Sign-out asks first (`auth.md` §12.2); session expiry
  keeps the local copy for the same user for 7 days.

### 13.6 Evidence dock (bottom)

The §5.5 dock with four tabs (one tab stop, arrows inside; `Esc` returns to the editor). The header's
right side names what is shown: "Run of v4 · 10:14 · scenario stuck-high-switch ▾" (the scenario
select lists the run's scenarios). With no run yet, the dock shows the plant's assertions as "Not
run" and "Run the program to check these assertions and record a trace."

- **Assertions** (count in `danger` when any failed): ID, plain-language rule, result over the run
  ("Passed in 3 of 3", "Failed in 1 of 3", "Not run"), checks. An assertion that passed with **0
  checks** says **"Not triggered"** (dashed circle, neutral; §11), never a green pass: its condition
  never came up, so it proved nothing. Safety rules carry the lock. Selecting
  a row lists its result per scenario below the table, each failure as "stuck-high-switch · 14.25 s
  to 20.00 s · <message>" with **Show in trace**, which opens Trace & plant on that scenario with
  the cursor at the window's start and the window in view. While the run is live, rows fill in as
  `assertion_result` events arrive; rows not judged yet say "Pending" (neutral, hollow circle). Side
  panel (≥ 1280 px): verification level, scenarios and faults covered, a short provenance
  (program version and hash, compiler, runtime) and **Open report**.
- **Trace & plant**: F2's `TraceViewer`, `PlaybackControls` and `PlantView` for one scenario. While
  that scenario runs, the trace is the live one (`io_sample` chunks, "Follow live" on); once the
  run has finished, the stored trace (`GET …/trace?scenario=`) replaces it, so what is judged is what
  is shown. Scenarios not reached: "This scenario was not run." A trace that fails to load: inline
  `ErrorState` with Retry.
- **Problems**: the editor's compile result (§5.4). On the run route, for a run that ended
  `compile_error`, the run's own diagnostics with "From the run of v4" in the header.
- **Run log**: `log` events (time, level icon and word, message), newest at the bottom, virtualised;
  it follows new lines unless the engineer has scrolled up ("Jump to latest"). `stage_changed`,
  `scenario_started` and `scenario_finished` appear as quiet separator rows.

### 13.7 Outcomes and the report

`VerificationReport` renders `GET /v1/runs/{id}/report` and nothing else: no number in it comes
from the live stream. It takes a report and callbacks, not a route, so F7's `/reports/[run]`
reuses it unchanged. It is semantic HTML (headings, lists, a description list), so it reads and
copies as plain text.

| Status / category | Badge | Headline |
| --- | --- | --- |
| `passed` | success, circle-check, "Passed" | "Every assertion and safety rule passed in all 3 scenarios against Motor start/stop (reference plant, level 3)." and, when a rule had no check in any scenario, "A6 was never triggered, so it was not exercised." |
| `failed` / `assertions_failed` | danger, octagon, "Failed" | "2 assertions failed in 3 of 3 scenarios." (distinct rules, as the dock counts them) then the failures first |
| `failed` / `compile_error` | danger, octagon, "Did not compile" | "The program did not compile. No scenario was run." with the diagnostics |
| `cancelled` | warning, triangle, "Cancelled" | "Stopped before it finished. Nothing is concluded about the program." |
| `timed_out` | warning, triangle, "Timed out" | "Reached its 03:40 limit. Nothing is concluded about the program." |
| `error` | warning, triangle, "Could not verify" | "Zoralogic could not finish this verification. Nothing is concluded about the program." with the report's `error.message` |

Only `passed` ever uses the success tone; a run that did not pass never shows a green summary.
Then, in order: the **draft label**; a summary line (scenarios passed and not run, checks, failed
results, where one rule failing in two scenarios is two results); per scenario (plant order): name, description, where it starts if that is not the plant's rest state, faults (triangle + fault id),
outcome, and its assertions (icon, status word, ID, rule, checks, each failure window with its
message and **Show in trace**), safety rules last with the lock; **Provenance**: program version and
full hash, plant and version hash, seed, compiler, runtime and image, simulator, sandbox image,
worker, timing, created, started and finished times, and each scenario's trace hash; hashes in mono
with a Copy button.

### 13.8 Runs pane (right, 384 px)

Header "Runs" with usage ("3 of 50 today"; `warning` at 0 left with the reset time).

- **Current run** (while one is active): program version, plant, the scenario list with each
  scenario's state (Pending, Running with spinner, Passed, Failed, Not run), queue position while
  queued.
- **History** (`GET …/runs`, newest first, Load more): one row per run: outcome badge (§13.7 words,
  or the live status with spinner), "v4 · Motor start/stop", relative time (absolute on hover),
  duration, "assertions failed" when that is why it failed. A filter "Only this version" uses `?program_id=`.
  Selecting a row opens the run route. Empty: "No runs yet. Run verifies your program against the
  plant you choose."
- 1024 px: the pane is an overlay sheet opened from a "Runs" button at the left of the run bar's
  main action (§4). From about 1046 to 1279 px it starts collapsed and opens beside the editor.

### 13.9 Run route: `/projects/[id]/runs/[run]`

The same workspace with the run pinned: the run bar, the dock and the Program pane's assertions show
this run. The centre has two tabs (`Alt Shift 1` / `2`):

- **Report** (default once finished): `VerificationReport`. While the run is live: "The report is
  written when the run finishes." above the live scenario list.
- **Program v4**: the verified version, read-only, with "v4 · sha256 9f2c41d0…" in the toolbar and a
  banner "This is the version this run verified." with **Back to your draft**.

Breadcrumb: "Projects / Motor start/stop ▾ / Run of v4, 10:14". **Back to your draft** (and the
project's name in the breadcrumb) returns to `/projects/[id]` with the draft exactly as it was; the
draft is never replaced by opening a run. Unknown or another organisation's run: `EmptyState` "Run
not found" with the §12.7 text and "Back to the project".

**Phone and any window below 1024 px, read-only:** one column: run header (outcome or live stage, plant, version,
times), the stage list vertically, then the report. No editor, dock, trace or Run; a line says
"Open on a larger screen to see traces and edit the program." The workspace route on a phone shows
the project name and its run history only. The header keeps the breadcrumb, the connection and the
account menu; usage and the API version give way.

**Leaving and returning.** Next.js keeps a page that was left mounted but hidden, and shows it again
on return. The editor starts afresh, and the draft is one object per user and project shared by both
routes: text not sent yet (Autosave off) is still there on return, and is what **Run your draft**
runs from the run route.

### 13.10 Live connection

`useRunEvents` opens `WS /api/v1/runs/{id}/events?after_seq=n` for a run that is not finished, and
reconnects with backoff (1, 2, 4, 8, capped at 15 s) from the last `seq` it processed. The status bar
shows "Live" (`ConnectionIndicator`): connecting, connected (neutral), reconnecting (warning, "Live
updates paused · the run continues on the server"), offline (danger). Events are merged by `seq`; a
duplicate is dropped. A close with `1000` or a `completed` event re-reads the run and its report.
A run that finished while the page was disconnected shows its stored report as soon as the page
reconnects. `4404` shows "Run not found"; `4401` runs the expired-session flow (§12.1). Every event is applied
as it arrives, and the page redraws at most every 50 ms, so that opening a run with thousands of stored events
does not freeze it.

### 13.11 Status bar

Connection to the API · Live (while a run is open) · run state ("Simulating 2 of 3", "Passed
10:15") · cursor (`Ln 36, Col 25`) · Structured Text · size against 64 KiB · compiler version ·
runtime version · plant and level.

### 13.12 Keyboard and announcements

| Keys | Action |
| --- | --- |
| `Ctrl Shift Enter` | Run (inside the editor too, where it replaces Monaco's "insert line above"); `Ctrl Enter` stays free for F5's composer |
| `Ctrl .` (`⌘ .`, the macOS cancel key) | Stop run (replaces Monaco's quick fix, which the ST editor does not use) |
| `Ctrl S` | Save version |
| `Ctrl B`, `F7` | Compile |
| `Alt Shift 1` / `2` | ST / Changes; on the run route, Report / Program (matched by key code, so macOS layouts work) |
| `F6` / `Shift F6` | Next / previous pane: run bar → program pane → editor → dock → runs pane. Focus returns to where it last was in the pane, first time in the editor to the code. From a separator it goes to the pane beside it. Collapsed side panes are skipped; dialogs and menus keep the key |
| `Ctrl Shift 1` / `2` / `3` | Collapse or expand the Program pane / the evidence dock / the Runs pane (§4, matched by key code) |

Polite announcements: "Run queued, position 2", "Compiling", "Simulating scenario 2 of 3:
stuck-high-switch", "Run passed: 3 of 3 scenarios". Assertive, once: "Run failed: A2, the tank never
overflows, in stuck-high-switch". Connection changes are announced by `ConnectionIndicator`.

### 13.13 Usage in the header and Settings

Header: "Runs today 3 of 50" (`GET /v1/me/usage`; tooltip: active runs and the reset time; `warning`
when none are left). `/settings` → Usage: runs used today, remaining, the concurrent limit and when
the count resets; Autosave on or off with one line on what it does.

### 13.14 What F4 does not show

The I/O spec, the agent and the workflow stages (F5); the ladder view (F6); comparing two runs
(Candidate); exports (F8, §17); choosing a seed (runs use seed 0, shown in provenance; Candidate);
deleting programs, drafts' history or runs (Candidates).

## 14. F5 in detail: describe, confirm the spec, agent runs

**Status:** Follows the plan approved by Haneef on 22 Dec, written before the screens from the
existing tokens and components, like §12 and §13. It traces to the F5 roadmap scope,
[`io-spec.md`](../specs/io-spec.md), [`agent-tools.md`](../specs/agent-tools.md) and
[`runs.md`](../specs/runs.md) §10. Where it differs from §3 or §5.6 and the mockup, this section wins.

| Question | Decision (22 Dec) |
| --- | --- |
| Plant | Chosen first, in the run bar. The server pins its I/O and interlocks into the spec |
| Stages | Describe, Spec, Generate & verify, Review & approve, Deploy |
| Program before a spec | Never locked. F4's manual path (write, Run) stays complete, so the centre switches between **Spec** and **Program** |
| Confirm | Confirming locks the version, then starts the agent run (§3) |

### 14.1 Bar

`StageBar` · plant select · run stages and elapsed (F4) · main action. Stages follow §5.1: Describe
is done once the spec has a draft; Spec needs you while the draft is not the latest confirmed
version, and is done ("v2 confirmed") otherwise; Generate & verify is locked until a version is
confirmed ("Confirm a spec first"), shows "round 2" while running, then the outcome. A stage button
moves focus: Describe to the composer, Spec and Generate & verify to that centre view. When the bar
is narrow the stage results give way first, then the run's stages show the current step only.

The plant select adds **No plant** ("Level 1: scripted inputs, no plant physics") above the
reference plants ("Level 3: simulated plant with injected faults"). With a draft, changing the plant
asks first when it would replace the draft's I/O.

Main action, at the right end:

| Centre | Situation | Button |
| --- | --- | --- |
| Spec | Draft not confirmed | **Confirm spec vN** (`action`). Disabled, with the reason beside it: "Answer 2 questions first", "Fix 1 problem first", "Saving…" |
| Spec | Latest version confirmed, no active run | **Generate and verify** (primary) |
| Program | As F4 | **Run** |
| Either | A run is active | **Stop run** |

If the run is refused after confirming (limits, unverified email), the version stays confirmed and
the reason of §13.2 appears beside **Generate and verify**.

### 14.2 Agent pane (right)

Header: "Agent", the month's AI budget ("US$0.42 of 10.00"; `warning` when used up) and **Run
history**, which switches the pane to F4's Runs pane and back. Body, oldest first: the conversation,
the spec block, then the rounds of the run on screen. Composer at the foot.

- **Messages** have author and time, no bubbles; yours have a 2 px left rule. While a reply is
  prepared: "Reading your description…". The reply is announced politely once, when complete.
- **Open questions** of the draft are a block with one input each and one **Send answers** button.
- **Spec block**: counts, the plant and level; "Needs you" until confirmed, then "v2 confirmed 09:12".
- **Interrupted reply.** The spec is read again. If the turn was stored it is shown; otherwise the
  text returns to the composer with "The reply was interrupted. Nothing was changed." and **Retry**.
- **Failures** say what happened and that the draft is unchanged: budget used up, AI paused, provider
  unavailable, a reply that was not a valid spec, too many messages (with the wait), a conflict
  (the newer draft is loaded and the text kept), the conversation limit.
- Messages may be sent during a run. A line says they change the draft for the next version, not
  the running one. Nothing is queued.
- Empty: what to include (inputs, outputs, sequence, what must never happen) and one example that
  can be inserted.

### 14.3 Spec review (centre)

Toolbar: Spec | Program (`Alt Shift 3` / `Alt Shift 1`), version select ("Draft", "v2", "v1"), sync state.
Sections: open questions, inputs, outputs, sequence, timers, interlocks, assumptions, checks,
scripted scenarios. Text is edited in place; every cell is an input reached by Tab, with Add and
Remove per row. An edit is sent about 0.8 s after typing stops, one request at a time.

- The spec is read-only while a reply is prepared: the agent works from the draft it was sent.
- A project without a program opens on Spec; with one, on Program.
- A problem is shown at its cell and counted in the toolbar. A draft with a problem is not sent and
  says so. Server errors with a location land on the same cells.
- Renaming a tag renames it in interlocks, checks and scenarios.
- With a plant, inputs, outputs and interlocks are read-only: "From Tank fill and drain". A note
  says a reference run judges the plant's own checks and faults, not the spec's checks.
- Scripted scenarios are read-only; ask the agent to change them.
- **Conflict** (someone else, or the agent, changed the draft): a dialog offers the newer draft or
  yours. Nothing is overwritten without this choice.
- A confirmed version is read-only with a lock and "Edit the draft".

The left pane shows the spec's groups with counts above F4's groups.

### 14.4 Rounds and outcome

One block per round: "Round 2 · v5", its state, the compile result (diagnostics unchanged), each
failing check once with its rule and scenarios, and **Review changes**, which opens its program
read-only in the diff view against the previous round. When the run ends, the kept program goes into
the editor unless the editor holds unsaved edits. Live steps name the current activity. The round the run kept is marked
"Kept". Only the kept round's traces are stored, so only its checks link to the trace.

The explanation sits below the verdict, titled "The agent's explanation", with the draft label and
"Written by the model; the result above comes from the checks." It is never styled as a result.

| End | Words |
| --- | --- |
| Passed | F4's headline with the level reached |
| Round cap | "Stopped after 5 rounds. The best attempt still fails 2 checks." then that attempt's report |
| Budget | "Not enough AI budget is left this month. Nothing is concluded about the program." |
| Paused | "AI is paused by Zoralogic. Nothing is concluded about the program." |
| Provider | "The AI provider did not answer. Nothing is concluded about the program." |

A **level 1** run shows its assertions and traces like any other, without the plant drawing:
"No plant: scripted inputs only".

### 14.5 Narrow windows

Below 1024 px, read-only as in §13.9: the conversation, the spec's groups, the rounds and the report.

## 15. F6 in detail: the ladder view

**Status:** Follows the plan approved by Haneef on 22 Dec, written before the screens from the
existing tokens, like §12 to §14. It traces to the F6 roadmap scope,
[`ladder-model.md`](../specs/ladder-model.md) and
[ADR-0019](../adr/0019-record-internal-values-for-display.md).

| Question | Decision (22 Dec) |
| --- | --- |
| Layout | The centre switches **ST \| Ladder \| Changes**. The ladder has the full width, with a short ST strip under it |
| Strip | Read-only, shows the selected rung's ST lines, collapsible, its state remembered in this browser |
| Selection | One selection for the ladder, the strip and the ST view |
| Power flow | Recorded values only. A value that was not recorded says so and is never drawn as off |

### 15.1 Where it appears

- In the draft, in a read-only version and on the run route (**Report | Ladder | Program**).
- A ladder program opens on Ladder. An ST program has no Ladder button: there is no ladder to show.
- `Alt Shift 4` opens it. The draft label and the verification status stay in the toolbar.

### 15.2 Drawing

```text
 1  Latch on START. STOP, the E-stop or a fault drop the motor.              seal_in
 ┃    START_PB        STOP_PB        ESTOP          FAULT            MOTOR    ┃
 ┣━━━━┥ ┝━━━━━┳━━━━━━━┥/┝━━━━━━━━━━━━┥/┝━━━━━━━━━━━━┥/┝━━━━━━━━━━━━━━( )━━━━━━┫
 ┃    MOTOR   ┃                                                               ┃
 ┣━━━━┥ ┝━━━━━┛                                                               ┃
```

- **Rung header:** number, comment, and the rung's id. The number and comment are always visible.
- **Contacts, coils, `(S)`, `(R)`** follow IEC 61131-3. The tag is above the element. Its address
  shows below it on hover, focus and selection, and always in print.
- **Timers and counters** are boxes with the name above, the type inside and named pins: `IN`, `PT`,
  `Q`, `ET`, or `CU`/`CD`, `R`/`LD`, `PV`, `Q`, `CV`. Presets are written as time (`T#2s`) or a count.
  The `R` or `LD` conditions are drawn from the left rail into their pin.
- **Comparison and move** are boxes: the operator with its two operands, and `MOVE` with value and tag.
- **Several outputs** branch after the conditions, first at the top.
- **ST block:** a box across the rung, titled "ST block", with its lines in mono.
- **Long rungs wrap** at the pane's width, between the items of the outer series. A numbered arrow marks
  where the line stops and where it goes on.
- **Zoom** 50 to 200 %: `+`, `−`, `0` (100 %), and **Fit width**, the largest zoom up to 100 % at which
  no rung wraps. Zoom is remembered in this browser. **Print** is beside it (§15.9).

### 15.3 Power flow

Three states, each with a line style and words, never colour alone:

| State | Line | Words |
| --- | --- | --- |
| On | `energised`, 3 px | "on" |
| Off | `fg-muted`, 1.5 px | "off" |
| Not recorded | `fg-muted`, 1.5 px, dashed | "not recorded" |

- Contacts, comparisons and wires follow the rules of `ladder.v1` §2 from recorded values. A coil is
  drawn from its tag's own recorded value; the wire before it from the power.
- Power after a timer or counter is its recorded `Q`. `ET` and `CV` show their recorded value.
- The bar above the ladder says what is shown: "Run of v4 · stuck-high-switch · 14.25 s", with a legend
  of the three states. It follows the trace cursor, in playback and live.
- The legend lists the dashed line, "not recorded in this run", when a part was not recorded.
- Values inside the PLC come from the run's internal values, all from one read
  ([`internal-values.v1`](../specs/internal-values.md) §4). Without that record only the I/O is lit.
- The run on screen must have run the program on screen. If not, the ladder is drawn without power
  flow and says: "The last run verified v2, not this program."
- No run: "Run the program to see its power flow." No power flow is drawn.

### 15.4 Selection and the ST strip

- Click or press `Enter` on an element to select it, or on a rung's header to select the rung.
- **Strip:** "Rung 3 · seal_in · lines 18–19" and those lines, with line numbers. Up to six lines, then
  it scrolls. **Show in ST** opens the ST view on them.
- In the ST view the selected rung's lines have a neutral band (`sunken`) and a `primary` left bar. Red
  stays for problems and failures. Moving the text cursor into another rung selects it.
- `Esc` clears the selection.

### 15.5 Editing the ST of a ladder program

While the text differs from its ladder version, a `warning` notice stays above the code: "Saving or
running this creates an ST version without a ladder view. Ladder version v3 stays in the history."
It goes away when the text is the same again. The Ladder view then shows v3 with "The ST has edits
that this ladder does not show." and cannot be edited.

Text that is unchanged is not a new version: Run runs v3 itself, and Save version saves its ladder.

### 15.6 Light editing

One row between the ladder and the strip, for the selected element:

| Selected | Control |
| --- | --- |
| Contact | **NO \| NC** |
| Timer | Preset, a number with `ms`, `s`, `min` or `h` |
| Counter | Preset, a whole number |
| Timer or comparison that uses a named time | The named time, in the same form (B9). The row names the other rungs that use it, because they change too |
| Rung header | Comment, 1 to 200 characters |
| Anything else | "Ask the agent, or edit the ST, to change this." |

- Each edit is compiled as a preview. The strip then shows the rung's lines as in Changes, `+` and `−`.
- Problems are shown at their rung and in the row, in the compiler's words. Nothing can be saved or
  run until they are fixed.
- Edited elements carry an "edited" mark. The row counts them ("2 edits not saved") and has **Discard**
  and **Save version**. Run saves them first.
- The new version shows "Not verified" until it is run. An edited ladder shows no power flow.
- Edits stay in this tab until saved; leaving the page warns. Until then the ST is read-only and says
  why, so the two never have edits at the same time.
- Editing is off, with the reason in the row: the ST has unsaved edits, an archived project, a read-only
  version or run. Changing structure, tags and values is not part of version 1.

### 15.7 States

| State | What shows |
| --- | --- |
| Loading | Static skeleton of three rungs |
| Failed to load | `ErrorState` with Retry; the ST view still works |
| Preview failed (offline, rate limit) | The edit stays; "Could not check this edit." with Retry |
| Power flow gap or older run | §15.3, "not recorded" |

### 15.8 Keyboard and screen readers

| Keys | Action |
| --- | --- |
| `Tab` | Into the diagram (one stop), then to the edit row and the strip |
| `←` / `→` | Previous / next element of the rung |
| `↑` / `↓` | Rung above / below, the nearest element |
| `Home` / `End` | First / last element of the rung |
| `Enter`, `Space` | Select |
| `+` / `−` / `0` | Zoom in / out / 100 % |

Every element has a name in words: "START_PB, normally open contact, %IX0.0, on". Every rung has a
sentence: "Rung 1, seal_in: when START_PB or MOTOR is on, and STOP_PB is off, … MOTOR is on." The same
sentences are the diagram's text equivalent. Values are not announced as they change.

### 15.9 Narrow windows and print

- 1024 px: as above. Below 1024 px, read-only on the run route: the ladder without editing or strip.
- **Print, A4 landscape:** light colours, 100 % or smaller, header with project, version, hash, status
  and the draft label, every address shown, no controls. A rung is never split across pages. Every page foot
  repeats the draft label and has the page number (F8).

## 16. F7 in detail: report, benchmark, scripted runs, plant drawing

Everything here follows the F7 scope in the [frontend roadmap](../roadmaps/frontend-roadmap.md),
[`runs.md`](../specs/runs.md) §6 and §10b, [`benchmark.md`](../specs/benchmark.md) and
[`plant-format.md`](../specs/plant-format.md) §8. There is no mockup: the pages are made of the parts of §11, §13 and §15.

### 16.1 "Scripted model"

A neutral badge with a clapperboard icon and the words **Scripted model**. It informs; it is not a warning and not a
result, so it uses no semantic colour. It stands beside the outcome wherever one is shown:

| Place | What shows |
| --- | --- |
| Agent pane, run route, phone view | The badge in the "Agent run" header |
| Run history | The badge on the row |
| Version lists, read-only version, ladder print | "Scripted model" beside the version |
| Report and its printout | The badge under the verdict, with one sentence |
| Explanation | "Stored text of the scripted model, not written by an AI." in place of "Written by the model…" |

Sentences in the report: "The agent's answers in this run were stored programs, not the work of an AI model." For a
manual run of such a program: "Program v3 was written by the scripted model, not by an AI model." When the value is
null: **Model not recorded**, "This run is from before Zoralogic recorded the model." Nothing is shown for a real model or
a program an engineer wrote.

### 16.2 Report: `/reports/[run]`

A page to read, link to and print, for members of the run's organisation. Nothing on it changes anything.

- **Access.** Signed out: to `/sign-in?next=…` and back. A run that does not exist and a run of an organisation the
  reader does not work in give the same page, word for word: "Report not found".
- **Order**, one scrolling column: project name (h1), program version, plant, time and hash; links to the sections;
  the verification report (§13.7) with the agent's explanation; **Plant and trace**; **Ladder**, when the program has
  one; **Structured Text**, every line, numbered. Two buttons: **Open in the workspace**, **Print**.
- **Plant and trace** is the dock's panel (§13.6) with a scenario choice. It opens at the first failure, or on the first
  scenario. "Show in trace" in the report moves there. The ladder shows power flow at the same cursor.
- **Links to it:** "Open report page" in the header of a finished run's report, also on a phone.

| State | What shows |
| --- | --- |
| Loading | Static skeleton |
| Failed to load | `ErrorState` with Retry, per section; the others still work |
| Not found | "Report not found", with a link to the projects |
| Still running | "This run has not finished yet.", its stage, and a link to the run. The page follows the run and shows the report when it ends |
| Did not compile | The report with its diagnostics; "No scenario was run, so there is no trace."; the Structured Text |
| Cancelled, timed out, error | The report as it is stored; the trace of the scenarios that ran |
| No usable program | The report; "No program was generated." in place of trace and program |
| Plant changed since the run | A note over the drawing: "The plant's description has changed since this run. The drawing shows the current one; the recorded values and results are the run's own." The same note is in the workspace |
| Plant no longer available | "This plant can no longer be drawn." The report stays |
| Phone | The report and the program; the trace needs a larger screen |

### 16.3 Printing the report

A copy made for paper replaces the page, as for the ladder (§15.9), in light colours without controls. Portrait: project,
draft label, verdict, scripted label, program version and full hash; every scenario and assertion; provenance; every line
of Structured Text, wrapped with its number. The ladder follows on landscape pages. The page foot repeats the draft label
and the page number. The plant and trace are not printed: the hash of each trace is. Anything that had not loaded is
named as missing. A PDF is made with the browser's own "Save as PDF"; the server makes none (Candidate).

### 16.4 Benchmark: `/benchmark`

In the navigation rail for signed-in users.

- **Nothing published:** "No benchmark result yet", what the benchmark will measure, and that nothing is shown before a
  real model has run it. Never a sample number. The methodology is shown under it.
- **Headline:** the held-out pass rate of the agent's final program, with the visible rate beside it and the same pair for
  the Structured Text baseline. Every rate carries its counts: "6 of 10 · 60 %".
- **One repeat:** "One repeat: these numbers describe this run and prove no difference.", beside the headline.
- **By stage:** a bar for held out and one for visible per stage, and the same numbers in a table with compiled first time,
  fault scenarios and why programs failed. Held out is the filled bar, visible the outlined one; no pass or fail colours,
  because a rate is neither.
- **Gained and lost** between stages, both directions, named by task. **Dropped** repeats with their cause.
- **Per task:** level, plant and for each stage held out and visible as icon and word, with the reason of a failure.
- **Effort and cost**, the settings, and **How it was measured** with its limits ([benchmark.md](../specs/benchmark.md) §8).
- An older result can be chosen when there is more than one.

States: loading, error with Retry, empty, one result. Phone: one column; tables scroll sideways.

### 16.5 Plant drawing

- **Passive items** (the filter column) are drawn in `fg-muted` with a label that says "not simulated". They have no state,
  so they never look energised, running or faulty. The drawing's text equivalent names them last.
- **Enlarge** in the header of the plant panel opens the drawing in a dialog of nearly the window's size, at the same
  cursor and with the time and faults in its header. `Esc` closes it. This is for the workspace, the report and `/plants/[id]`,
  where text in a large plant is small.
- **One wording:** an input that reads FALSE while pressed is "normally closed" everywhere, the E-stop included.
- The catalogue shows where a scenario starts, as text under its name, when that is not the plant's rest state.

## 17. F8 in detail: export and print

Everything here follows the F8 scope in the [frontend roadmap](../roadmaps/frontend-roadmap.md) and
[`export.md`](../specs/export.md). There is no mockup. The plan was approved by Haneef on 23 Dec 2026.

### 17.1 Where a program can be exported

A button **Export** (download icon) opens one dialog. It is a dialog and not a menu, because the verification status, the notes
and the reasons must be read before a download, and a menu can hold only actions.

| Place | What it exports |
| --- | --- |
| Read-only version (§13.3), in its bar | That version |
| Run route (§13.9), beside the version and hash | The run's program. Nothing is offered when the run has none |
| Report (§16.2), beside **Print**, also on a phone | The run's program, likewise |
| Draft editor, in "More editor actions": "Export v3…" | The saved version that the editor shows. With text or ladder edits that are in no version it is disabled and says "Export: save a version first" |

A draft is never exported: only a saved version has a hash and a verdict.

### 17.2 The dialog

In this order, so that the status is read first:

1. **Title:** "Export v3".
2. **Status:** the verification badge with its level, the draft label and, where it applies, the scripted label (§16.1).
3. **"The file says:"** the sentence of the API, unchanged. It is the first statement in both files.
4. **The run that decided:** "From the run of 21 Dec 2026, 21:51 on Motor start/stop.", with a link to its report. When the page shows
   another run: "This is not the run on this page. The newest run of v3 that passed or failed decides what the file says."
5. **The formats**, each with its name, what it is for, its file name in mono and a **Download** button:
   - **Structured Text** (`.st`): "The exact saved text under a header. Its I/O addresses are for the OpenPLC runtime: change them before use in
     another tool."
   - **PLCopen XML**: "For other IEC 61131-3 tools. It has no I/O addresses: link every point there before use. An input that is not
     linked reads FALSE."
6. **"Both files hold Structured Text."** For a ladder program: "Both files hold Structured Text. The ladder is not in them."

- A format that is not available has no button. "Not available for this program" and every reason stand in its place, with "Line 12" where the API names one.
- A failed or unverified program can be downloaded. Its badge is `danger` or `warning`; only `passed` is green.
- No text says that the files import into CODESYS until the import log says so.
- The status is read from the API again at every opening, because a run may have finished since.

### 17.3 States

| State | What shows |
| --- | --- |
| Loading | Static skeleton of the status and the two formats |
| Could not load | `ErrorState` with Retry; no download is offered without its status |
| Downloading | "Downloading…" on that button, disabled; the other one still works |
| Downloaded | "Downloaded motor-start-stop-v3.st" beside the button, announced politely. The dialog stays open |
| Download failed | The API's message under that format, announced; the button is ready again. For a rate limit: "Try again in 40 s." |
| Refused (`409`) | The reasons, as for a format that is not available |
| Not found | The API's message; no formats |
| Session expired | The sign-in flow of §12.1 |

### 17.4 Keyboard and narrow windows

`Tab` goes through the link, the download buttons and Close. `Esc` closes. Focus returns to the button that opened the dialog, or to "More editor
actions". On a phone the button of a format stands under its text; the dialog scrolls inside the window.

### 17.5 Print

The printouts of §15.9 and §16.3 stay as they are, with these additions:

- The ladder printed alone has the page foot of the report: draft label and "Page 2 of 4".
- Structured Text starts on a new page, as the ladder does.
- A scenario and the provenance each stay on one page, so rows are never read without their name. Only the first scenario may
  break, because it starts under the summary, and one that is longer than a page.
- Every page reads the same in greyscale: a result is an icon and a word, never only a colour.

## 18. F10 — Plant composer review

The F10 roadmap, [plant-composer.v1](../specs/plant-composer.md) and ADR-0008 govern this
extension to §14. The workspace keeps the same panes, stage bar and design tokens.

- The Plant selector adds **Compose a plant** between **No plant** and the reference plants.
  This choice belongs to the workspace. The specification carries no reference plant. Confirming
  the spec requests a proposal instead of starting the scripted run. An already confirmed
  matching spec can go straight to **Propose plant**.
- In the centre Spec view, review the proposal alongside the exact locked spec. Show progress,
  failure with retry, or the proposed components, connections, I/O, scenarios and checks.
  Show a lock and words on fixed safety rules. Explain that the same misunderstanding in
  the program and model can pass the checks. A schematic derived from bindings and component
  references has no invented wiring or live readings. A text equivalent accompanies the drawing.
- Label editable parameters with units and bounds. Save valid edits after 800 ms of inactivity,
  one revision at a time. Retain rejected input and explain the problem. On a conflict, require
  an explicit reload before accepting a different revision. Never apply old edits to another model.
- **Confirm and verify** locks the saved plant and starts the agent run on the returned version.
  Ctrl+Shift+Enter follows the enabled stage action. If the run is refused, the locked model
  stays available for **Generate and verify**. Never start a run on page load. A different
  specification needs a new proposal. Replacing a draft requires a deliberate choice.
- Show the actual level and plant of each run, including on narrow read-only screens.
  Level 2 means closed-loop checks with injected faults against the confirmed model.
  A composed plant cannot be deployed. Below 1024 px review is read-only.

## 19. F11 — Evaluation dashboard

The signed-in `/benchmark` page extends §16.4 under [benchmark.v1 §9](../specs/benchmark.md#9-evaluation-protocol-b11).
Only published results appear. With none, show the existing explanation and method without
sample figures or a fixed task count.

- **Result.** Start with the newest publication. Identify provider, model, task set, scored
  repeats and date. Lead with the held-out change from first answer to repaired in percentage
  points. Show the visible change separately. The three ladder stages share a generation.
  Plain Structured Text uses a separate answer and changes language.
- **Compare with.** Optionally choose another published summary. Show both configurations
  and the second minus the first on common scored repeats. Label the matched task and repeat
  counts. Never subtract independent headlines. Keep single-result sections available during
  loading, offline or after an incompatible choice. Allow changing or clearing the choice.
- **Evidence.** Use neutral SVG marks, distinct shapes for held-out and visible outcomes,
  labelled scales and 95% interval whiskers. Tables repeat the values and counts. Keep rates
  and percentage-point changes distinct. Missing intervals stay unavailable. Older summaries
  retain their recorded rates and counts even without statistics.
- **Effort.** Show the range, quartiles and median for rounds, wall time and each cost per
  scored repeat. Keep total spend including drops separate.
- **Details.** Show compilation, fault cases and failure reasons by stage, separately for
  visible and held-out scenarios where applicable. Expand a task by keyboard or pointer for
  repeat outcomes, failed checks and effort. Distinguish difficulty from verification method.
  Keep gained, lost and dropped repeats identifiable, with the reason for each drop.
- **Report downloads.** Each chart exports as a standalone SVG with its context. The selected
  run exports the B11 CSV columns in task, repeat and stage order. Three ladder rows share one
  agent cost. The comparison CSV includes both summary IDs, matched counts, metrics, units,
  estimates and bounds. Only offer downloads when the corresponding data is available.
- **Layout.** Use the existing panel, text, border and focus tokens in both themes. Stack
  sections on narrow screens and keep horizontal scrolling local to wide tables and figures.
  Retain skeletons, retryable errors and the methodology. Label cached data when offline.

## 20. F13 in detail — Platform administration

**Approved by Haneef, 27 Dec 2026.** [ADR-0018](../adr/0018-platform-administration.md),
[admin.v1](../specs/admin.md) and [auth.v1](../specs/auth.md) govern these screens.
The [phase roadmap](../roadmaps/frontend-roadmap.md#f13--platform-administration-console)
lists all twelve routes. Reuse the existing design tokens.

### 20.1 Review the four mockups

Open [admin.html](mockups/admin.html) offline. The sample records are fictional. The selector
under **Design preview** switches between the two roles. This selector, the preview shortcuts
and the sample data are only for review. The product gets its role from the signed-in session.

| View | How to reach it | Review |
| --- | --- | --- |
| Overview | `?screen=overview` | A paused AI switch, available workers, budget, queue and run counts |
| User detail | `?screen=user` | Compare support and administrator actions. Follow the membership to its organisation. |
| Organisation detail | `?screen=organization` | Follow the member back to the account. Inspect the suspension warning. |
| Action dialogs | `?screen=dialogs` | Try an empty reason, then a reason and `pause runs`. The preview stops before collecting a code. |

Append `&theme=dark` or `&role=support` to any example. The platform controls behind the dialogs
are also available with `?screen=platform`. Use `?screen=verify` for a read challenge or
`?screen=stepup` for a write challenge. Navigation to lists outside these examples and the
return to the product are illustrated only. Times and proof counters are fixed in the mockups.

### 20.2 Entry, identity and navigation

- In the product account menu, show **Admin console** only for a non-null `platform_role`.
  Keep the console in a separate route group. Check access before showing staff information
  on any deep link. Signed-out users follow §12.1 of auth.v1. Customers get the ordinary
  not-found screen, with no staff navigation. The API checks access on each request.
- Keep **Admin console · Administrator** or **Admin console · Support**, read and write time
  remaining, theme, account menu with sign-out and **Back to product** visible across the top
  at 1024 px and wider. Back goes to Projects. A labelled navigation rail marks the current
  section. Use neutral panels, the existing focus ring and a text label with every state.
- Only administrators see registration controls or the beta invitations page. Support can
  read switch states, end one customer's sessions and send verification and password reset
  emails. Hide all other writes from support. Never offer account actions on staff, including
  the current operator. Staff roles are read-only.
- Read and write timers need separate server expiry times. Read access lasts 30 minutes
  after TOTP or a recovery code. Only TOTP permits writes, for 10 minutes. Use
  `admin_read_expires_at` and `admin_write_expires_at` from [auth.v1](../specs/auth.md).
  Show **Verification required** when a window lapses. Hide protected data on read expiry
  and recheck on return to the tab. Never use the countdown to grant access.

### 20.3 Data views

- **Overview.** Lead with counts. Align today and this month's run counts by status, with
  neutral bars for today's distribution. Show queue age or oldest queued time, worker and
  sandbox availability, deployment counts, both switch states and AI spend against budget.
  Include reservations in spend. For a zero budget show the amount without computing a ratio.
  Label UTC and USD. Link to the relevant control panel before offering changes.
- **Users and organisations.** Search on submission so each keystroke does not create an audit
  entry. Support email prefix or exact user ID and status, or organisation name prefix.
  Show the entity ID, name, state and any suspension reason above the details. Link between
  users and organisations through memberships. Reading a detail page is audited.
  Show session metadata, recovery state, recent audit, usage and limit overrides on user
  detail. Show members, project count, runs, deployments, spend and overrides on organisation
  detail. Distinguish default limits from zero. Allow clearing an override explicitly.
- **Runs.** Filter by status, organisation, mode and UTC time range. Open a metadata drawer
  with identifiers, timings, status, failure category, failing assertion IDs, verification
  level, versions, rounds and cost where supplied. Only offer cancellation for unfinished
  runs. Wait for the server and refresh after a conflict. No links into customer projects.
- **Usage and cost.** Select UTC month and optionally organisation. Group costs by day,
  organisation, provider and model. Label settled and reserved USD separately and accompany
  each chart with a table. Changing the current global budget is an administrator action.
- **Platform controls and beta.** Separate AI calls, new runs and global session revocation.
  State that revocation preserves the acting session. Registration offers open, invitation
  only and closed. List invitation email, creation, expiry and use or revocation. Invite
  and revoke through the standard dialog. Never display invitation tokens.
- **Deployments, audit and staff.** Paginate targets independently of deployments. Never
  offer rig controls. Filter audit by event type, organisation and user. Use only the
  returned event fields, including actor, subject, time and reason. The staff list shows
  role, account and grant time. Role changes remain a server command.
- Use only the metadata in admin.v1. Exclude program source, specifications, prompts, agent
  logs, traces and credentials from the page and its data requests.

### 20.4 Confirming an action

1. Name the action, target and effect. Put the relevant value fields first. Require a
   nonblank reason of at most 200 characters, with the audit notice beside it. Keep Cancel
   as the initial focus. For a switch or global revocation, show the exact confirmation
   from admin.v1 and require a match. Disable repeat submission while the request is pending.
2. For a read challenge offer an authenticator or recovery code. For a write challenge
   ask only for an authenticator code, even if the read window expired. Direct staff who
   need MFA setup to account settings. Keep the pending action in memory while verifying.
3. Retry once after successful verification. Cancel discards the pending request. Never
   resubmit a write on a network error. Check the current state and audit log before
   attempting an uncertain action again. Refresh affected records, audit and overview on
   success. Announce the result and return focus to the opener or the updated section.

### 20.5 States and accessibility

- Use in-memory queries under `admin`. Use API cursors, reset pagination when a filter
  changes, and clear staff data on sign-out or loss of access. Poll the overview every
  30 seconds and runs every 15 seconds only while visible. Include manual run refresh.
- Use static skeletons on first load, specific empty results with a way to clear filters,
  retryable errors and a dated stale indicator when offline. Keep unaffected panels usable
  on partial failures. Disable writes while disconnected. Respect rate-limit delays.
  A staff permission denial must hide previously loaded restricted data.
- Provide a skip link, semantic table headings, keyboard-accessible row actions and visible
  focus. Trap dialog focus, announce field errors and restore focus on Escape. Avoid
  announcing a countdown every second. Pair colour with words or icons. Respect reduced
  motion. Keep wide tables locally scrollable, stack narrow panels and use read-only
  views below 1024 px. Check light and dark at 1440 px and 1024 px.

## 21. F12 local beta readiness

Public Terms and Privacy pages show the dated drafts. On protected pages, keep the intended
URL while showing both texts, a single explicit acceptance action, sign-out and data controls.
Settings adds Privacy and data with acceptance history, a personal ZIP and deletion. Focus
Cancel first and explain immediate sign-out, retained records and the seven-day email link.
Use the existing audited staff action dialog for deletion and show a pending state.

On Projects, a compact inline tour covers Describe, Verify and Report. Allow Back, Next,
Skip and replay. Never submit work or incur usage. Keep usage and limits in Settings.
Meet WCAG 2.2 AA in both themes. For production routes measure the median LCP of five cold
loads (2.5 s maximum) and gzip initial script bytes (350 KiB, 500 KiB for project and run
workspaces). Load editor and chart implementations only where needed.
