---
name: ai-plc-ui
description: Mandatory rules for ANY user-interface work in this project (apps/web) - new screens, components, styling, layout, ladder diagram, plant view, ST editor, charts, copy, accessibility or UI review. Read it before touching UI code; it decides which design skills to use and in what order.
---

# AI PLC UI rules

This is an engineering instrument used by automation engineers and students to write, verify
and deploy control logic. It must feel like precise industrial software built by people who
know PLCs, never like a generic AI-generated SaaS template.

These rules override generic advice from other design skills. Where this file is silent, use
the skills below.

## 1. Workflow (every UI task)

0. **Read the documents first**: the phase in `docs/roadmaps/frontend-roadmap.md`, the specs and
   ADRs it references, then the interface design (`docs/design/spec.md`). The documents decide
   what a screen does; the design and mockups guide how it looks (order of authority in
   `AGENTS.md`, Part 2). If a mockup shows something no document supports, ask before building it.
1. **Read the approved design system** in `apps/web/design-system/` (`MASTER.md`, then any
   page override in `pages/`). If it does not exist yet, do not build screens: propose one
   (step 2) and get the developer's approval first.
2. **Direction and design system** (only when creating or changing the system): use the
   `frontend-design` skill for the aesthetic direction, grounded in sections 2 and 3 below;
   use `ui-ux-pro-max` to generate and check tokens:
   `python3 .claude/skills/ui-ux-pro-max/scripts/search.py "industrial automation engineering tool" --design-system --density 8 -p "AI PLC" --persist --output-dir apps/web`
   Treat its output as input to review, not as the answer; it never overrides section 3.
3. **Implementation lookups**: `ui-ux-pro-max` with `--stack nextjs` or `--stack shadcn`
   and `--domain ux` for one concern at a time (focus handling, forms, tables, charts).
4. **Framework APIs**: this is Next.js 16; read `apps/web/node_modules/next/dist/docs/`
   before using an API you have not used in this repo (see `apps/web/AGENTS.md`).
5. **Build with real domain data** (section 6), then run the checklist (section 8) and look
   at the result in a browser at desktop and tablet widths before calling it done.

## 2. Product character

- **Calm, dense, exact.** Engineers scan for state and anomalies. Favour information density
  with clear hierarchy over whitespace-heavy marketing layouts.
- **Desktop-first workspace.** Primary use is a laptop or desktop. Tablet must work. Phone
  gets read-only views (run status, reports, approvals history).
- **The verification story is the hero.** Every result shows what was checked, at which
  verification level, and what passed or failed. Never show generated code without its
  verification status.
- **Safety is visible.** Generated programs always carry a persistent "Draft - requires
  engineer review" label. Deployment is deliberate (section 5.6).

## 3. Colour: high-performance HMI rules

Follow the principles of ISA-101 (high-performance HMI) and the indicator colour meanings of
IEC 60073:

- **Neutral by default.** Backgrounds, panels, normal equipment and running-normally states
  use neutral greys. Colour is reserved for meaning, so abnormal states stand out.
- **Semantic colours, never decorative:**

  | Meaning | Colour | Use |
  | --- | --- | --- |
  | Emergency, danger, failed safety check, E-stop | Red | Alarms, failed assertions, E-stop state |
  | Abnormal, warning, degraded | Amber / yellow | Warnings, retries, stale data |
  | Normal, safe, passed | Green (sparingly) | Passed checks, verified badge |
  | Mandatory action / needs input | Blue | User must confirm spec, approve deploy |
  | Energised / active signal | One dedicated accent (not red/green) | Live power flow in ladder, active outputs |

- **One brand accent at most**, used for primary actions and focus. It must not collide with
  any semantic colour above.
- **Never colour alone.** Pair every state with an icon, text label or shape (red-green colour
  blindness is common in this audience). Contrast: WCAG 2.2 AA minimum (4.5:1 text, 3:1 UI).
- **No** gradients for decoration, glassmorphism, neon glows, purple-blue "AI" gradients or
  coloured shadows.
- Light and dark themes are both first-class (control rooms and labs use both); semantic
  meanings stay identical across themes.

## 4. Typography and data

- A neutral sans for interface text; a monospace for code, tags, addresses and live values.
  Fonts are chosen in the design system and self-hosted (no runtime font CDNs).
- **Tags are always monospace and shown exactly as defined** (`START_PB`, `T2_HIGH`,
  `P1_FEED`). Addresses use IEC notation (`%IX0.0`, `%QX0.1`, `%IW0`).
- Numbers use tabular figures, right-aligned in tables, always with units (`s`, `L`, `NTU`,
  `%`). Timer presets show both value and unit (`T#30s`).
- Sentence case for labels and buttons. Short, concrete copy in the engineer's vocabulary
  (rung, coil, interlock, scan, preset); no marketing language inside the app.

## 5. Domain components

### 5.1 Application shell

The workspace has one fixed shape (`docs/design/spec.md` §3, decided 17 Dec): project and I/O
spec (left), editor or ladder (centre) with the evidence dock below it (assertions, trace and
plant view, problems, run log; collapsible), runs in F4 and the agent from F5 (right), a run or
stage bar on top and a status bar at the bottom. Panes resize with the pointer and the keyboard.
Keyboard shortcuts for run, stop, switch view and focus pane. A persistent connection/run status
indicator.

### 5.2 Ladder diagram (`render` from the ladder model only)

- IEC 61131-3 LD conventions: left and right power rails, rungs read left to right, NO
  contact `--| |--`, NC contact `--|/|--`, coil `--( )--`, set/reset coils `(S)` `(R)`,
  timers/counters/comparisons as function-block boxes with named pins and preset values.
- Rung numbers and rung comments always visible; tag name above each element, address on
  hover/focus.
- During simulation, energised paths use the single "energised" colour plus a thicker stroke;
  de-energised stays neutral. Do not use red/green for power flow.
- SVG only, crisp at any zoom, printable, keyboard-navigable (arrow keys move between
  elements), and selectable elements cross-highlight the matching ST lines.
- Free-form ST blocks render as a labelled ST block within the rung area.

### 5.3 Structured Text editor

Monaco with the project's ST grammar. Compiler diagnostics inline at the right line with the
STruC++ message. Read-only diff view when the agent repairs code between rounds.

### 5.4 Plant view

Simplified P&ID style (ISA-5.1-inspired symbols): tanks with level fill, pumps, valves,
motors, conveyors, sensors with their tags. State is shown by symbol fill plus a text label,
not colour alone. Flow animation only while the process runs; respect
`prefers-reduced-motion` with a static state. Injected faults are marked on the affected
device with an explicit "FAULT INJECTED" label.

### 5.5 Verification report and trace

- Stage timeline: Spec, Generate, Compile, Verify, Done/Failed, with round count.
- Each assertion: icon + status text + plain-language rule + link to the trace window where
  it failed.
- Traces look like a logic analyser: digital signals as step lines, analog as lines, shared
  time axis, cursor with values for every signal at that time.
- State the verification level reached (specification checks, closed-loop simulation,
  reference plant).

### 5.6 Approvals and deploy

Deploying to hardware requires a confirmation dialog showing program name, version and hash,
the verification result, the target device, and a typed confirmation. Destructive or
hardware-affecting buttons are never the default focus. Every deploy shows who approved it
and when.

### 5.7 States

Every data view designs its empty, loading (skeletons for layout, not spinners for whole
pages), error (what happened and what to do), stale/disconnected and partial states.

## 6. Use real domain data

Mockups, stories, tests and screenshots use realistic content, never lorem ipsum or generic
SaaS placeholders. Example I/O for the wastewater reference plant:
`START_PB %IX0.0`, `STOP_PB %IX0.1`, `ESTOP %IX0.2`, `T2_HIGH %IX0.6`, `TURBIDITY %IW0`,
`P1_FEED %QX0.0`, `P2_DECANT %QX0.1`, `AIR_PUMP %QX0.2`, `SLUDGE_VALVE %QX0.3`.
Example assertions: "P1 never runs while T2_HIGH is true", "ESTOP switches off every output
within one scan".

## 7. Implementation rules

- Components: shadcn/ui (Radix-based) copied into `apps/web/src/components/ui` and restyled
  entirely through design tokens. Domain components live in
  `apps/web/src/components/<domain>/` (ladder, plant, trace, editor, run).
- Tokens: CSS variables in `globals.css` via Tailwind v4 `@theme`, generated from the design
  system. **No raw hex values or arbitrary colours in components.**
- Icons: one icon set (lucide, as used by shadcn/ui), one stroke width. **No emoji as icons.**
- Motion: Motion (formerly Framer Motion) for meaningful transitions only (state changes,
  pane resizing, flow). Durations 120-240 ms; exits faster than entries; honour reduced
  motion.
- Accessibility: WCAG 2.2 AA; visible focus on everything interactive; every icon button has
  an accessible name; charts and diagrams have text equivalents (assertion table, tag list).
- Performance: virtualise long logs and traces; stream live I/O without re-rendering the
  whole page; keep diagrams in SVG with memoised rungs.

## 8. Pre-delivery checklist

- [ ] Follows the approved design system; no raw hex, no new ad-hoc colours.
- [ ] Colour used only with meaning (section 3) and never alone.
- [ ] Tags, addresses and values in monospace with units.
- [ ] Empty, loading, error and disconnected states designed.
- [ ] Keyboard: reachable, visible focus, logical order, shortcuts documented.
- [ ] Contrast AA in light and dark themes.
- [ ] Reduced-motion respected.
- [ ] Real domain data in the screen and its tests.
- [ ] Generated code shows its verification status and the draft label.
- [ ] Checked in a browser at 1440 px and 1024 px widths; phone view read-only where relevant.
- [ ] `ui-ux-pro-max` `references/quick-reference.md` sections 1-3 passed.

## 9. Never

Purple/blue AI gradients; glassmorphism; emoji icons; centred marketing heroes inside the app;
"Hero + 3 features" layouts for app screens; decorative red or green; generic dashboard
cards with vanity metrics; lorem ipsum; stock illustrations of robots or circuit boards;
hiding verification failures behind a success-coloured summary.
