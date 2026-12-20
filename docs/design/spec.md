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
| 4 Review & approve | **Approve program vN** (action blue); Request changes | Verification passed at the chosen level |
| 5 Deploy | **Deploy to rig…** opens the deploy dialog | An engineer approved this exact version |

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
bar), and the spec pane collapses to its tree icons. Phone: read-only run status, reports and
approval history only (`ai-plc-ui` §2).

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

- **Approve program vN** (stage 4) records who approved which hash and when, removes the draft
  label from that version only, and unlocks stage 5. An open point must be resolved first.
- **Deploy dialog** (`alertdialog`): program name, version and hash; verification result and
  level; who approved it and when; target (device, runtime, I/O link, reachability); what is
  running now; a warning that the rig's hardwired E-stop is the safety device and the software
  cannot replace it; a check box "I am at the rig and can see the tanks, pumps and valve"; and a
  typed confirmation of the program name and version. **Cancel has the initial focus**; the
  deploy button stays disabled until both confirmations are complete. Esc cancels.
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
| `Alt Shift 1` / `2` / `3` | Program pane | ST / Changes / Ladder (from F6) |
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
| `pump`, `motor` | Running: `energised`, "running · 8.0 L/s"; otherwise "off" |
| `level_switch` | Its tag in the plate; "LS high · reads FALSE" (what the PLC reads) |
| `level_sensor` | "LT"; the reading in % |
| `pushbutton`, `selector` | Pressed: heavier outline and `sunken` fill, "pressed"; "released". Label and state to the right of the symbol |
| `estop` | Pressed: `danger` ring and "PRESSED"; "released". Active-low wiring is read from the I/O map. Label and state to the right |
| `lamp` | On: `energised`, "on"; "off" |

**Faults.** A device whose input, component or E-stop is the target of a fault active at the cursor
gets a dashed `warning` frame around the symbol (switches and sensors: around the symbol and its
label), with "FAULT INJECTED" and what the fault does written below its labels, never across
another device's text ("stuck at FALSE", "wire
break, reads 0 %", "jammed", "pressed by the scenario"). When the faulted signal names an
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
  plant, E-stop active low, actuator, indicator), scale, description, and the value at the cursor;
  a faulted row has a `warning` edge and a "FAULT INJECTED" badge. Cells never wrap; the
  description truncates first, with its full text on hover.
- **Scenarios and faults**: scenarios (id, what happens, length, fault badges, operator actions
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
| `/verify-email`, `/reset-password`, `/invitations/accept` | Token pages (§12.4) | Same |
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
**Create account**), then seven sections:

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

### 12.4 Token pages

`/verify-email`, `/reset-password` and `/invitations/accept` read `#token=…` from the fragment, then
remove the fragment from the address bar (`history.replaceState`), so it is not left in history or
copied by accident. Same card as §12.3.

| Page | Flow | Result |
| --- | --- | --- |
| Verify email | Posts the token on load (one attempt), spinner "Verifying your email…" | "Email verified." with "Go to projects" (signed in) or "Sign in" |
| Reset password | New password (`new-password`) + Set new password | "Password changed. Every session was signed out." with "Sign in" |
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

The project's shell until F4 adds the workspace. Breadcrumb "Projects / <name>". A header block:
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
  fails again the error shows on the screen that started it. Triggered only by `403
  reauthentication_required`.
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
