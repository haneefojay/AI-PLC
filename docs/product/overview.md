# Product overview

## Problem

Writing PLC logic is slow and error-prone, and it depends on expensive vendor software and
training hardware. Typical bugs (a missing interlock, a sequence that stalls, two outputs
fighting each other) are usually found during commissioning on the plant floor, where they
are costly or dangerous to fix. Students rarely get hands-on PLC time, and small
manufacturers often cannot hire a dedicated controls engineer.

General-purpose AI chat tools can already produce PLC code, but they do not check it against
a running process. Their output is a guess.

## Product

A web application where a user describes a process in plain English and an AI agent:

1. turns the description into a structured I/O specification (inputs, outputs, timers,
   sequence, interlocks) and asks clarifying questions until the user confirms it;
2. generates the control logic as a ladder model, compiled deterministically into
   IEC 61131-3 Structured Text;
3. compiles the program and runs it against a simulated plant, including injected faults;
4. repairs the program when a check fails, within a fixed number of rounds;
5. returns the program, the ladder diagram, the simulation trace and a report of what was
   checked;
6. exports the program in vendor-neutral formats, or deploys it to a controller after a person
   approves on site.

**The contribution is the verification loop:** generated logic is tested against a running
process with fault injection before it is shown as a result or allowed near hardware.

The product is general-purpose. The wastewater treatment rig built for the final-year project
is one reference plant used to demonstrate deployment to real hardware.

## Users

| User | Need |
| --- | --- |
| Automation engineers and system integrators | A fast, checked first draft of control logic in a standard language |
| Mechatronics and electrical students | Practice PLC programming and see logic run without expensive trainers |
| Small manufacturers (bottling, packaging, water treatment, food) | Reliable control logic without a dedicated controls engineer |

## Scope

### Version 1

- Web app: prompt, I/O spec review, Structured Text editor, ladder view (read and light
  editing), live plant view.
- Agent loop with configurable AI provider (Anthropic or OpenAI).
- Verification at three levels (see [ADR-0008](../adr/0008-verification-levels-for-general-processes.md)):
  spec-derived checks for any process, closed-loop simulation for plants built from a
  component library, and hand-built reference plants.
- Reference plants: motor start-stop with emergency stop, tank fill and drain, wastewater
  treatment (sequencing batch reactor).
- Export: `.st` file and PLCopen XML, with import verified in CODESYS.
- Deployment to an OpenPLC runtime driving the wastewater treatment rig, with on-site approval.
- Accounts (our own authentication service, optional MFA), organisations with owners, admins
  and members, invitations, per-user usage limits and isolated execution, ready for public
  testers.
- A platform administration console for the Zoralogic team: overview of every organisation,
  suspension, session control, limits, spending switches and the audit log, with customers'
  content kept private ([ADR-0018](../adr/0018-platform-administration.md), proposed).
- A published benchmark comparing the agent with and without the verification loop.

### Later

- Direct download to vendor PLCs (Siemens, Allen-Bradley, Schneider); users import exported
  files into their own tools instead.
- Function Block Diagram and Sequential Function Chart editors.
- Local bridge for deploying to users' own controllers over the internet.
- Single sign-on, social sign-in and billing (the data model is organisation-scoped from the
  start; teams moved to Version 1 with ADR-0013).
- Safety certification (SIL).

## Success criteria

1. A new user describes a process and sees verified code and a ladder diagram in under two
   minutes for a reference-plant task.
2. The simulator visibly shows correct operation, and the agent catching and fixing an
   injected fault.
3. The same program runs on the physical wastewater treatment rig.
4. A measured benchmark pass rate, compared with the same model without the verification loop.
5. Generated programs import cleanly into CODESYS.
6. Outside testers use the hosted beta, and an internal security review finds no open critical
   issues.

## Safety position

- Generated programs are always labelled as drafts for review by a qualified engineer.
- Verification shows correct behaviour in the confirmed scenarios and fault cases; it is not a
  proof of correctness. The product claims "verified against the confirmed specification and
  plant model", never "proven correct".
- Safety rules (for example, the emergency stop switches off every output; no conflicting
  outputs; fail-safe defaults) are fixed checks the agent cannot edit.
- Nothing reaches hardware without explicit approval by a person on site, and every
  deployment is logged.

## Name

The product is called **Zoralogic** (chosen 17 December 2026). It is a coined word: an
invented prefix joined to "logic", as in Programmable Logic Controller. The planning documents
used the working title "AI PLC Programming Assistant"; internal code identifiers keep the
`aiplc` prefix so that the rename does not touch package names or settings.

A web search found no company or product using the name. Before it is announced publicly:

- [ ] register a domain (zoralogic.com, .io or .ai);
- [ ] run a business-name search with the Corporate Affairs Commission (Nigeria);
- [ ] run a trademark search before selling outside Nigeria ("Zora" alone is used by an
      unrelated NFT platform).
