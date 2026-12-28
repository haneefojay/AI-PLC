# Documentation

| Section | What it covers |
| --- | --- |
| [Product overview](product/overview.md) | Problem, users, scope, success criteria and safety position |
| [Architecture overview](architecture/overview.md) | System context, containers, the verification loop, data flow, security model and the backend structure (kernel and modules, ADR-0017) |
| [Third-party components](architecture/third-party.md) | Pinned external components, their licences and what they ask of us |
| [Spikes](spikes/) | Time-boxed experiments and their evidence (for example B1: driving OpenPLC Runtime v4) |
| [Architecture decision records](adr/README.md) | Why the main technical choices were made, one decision per record |
| [Roadmap index](roadmaps/roadmap-index.md) | How to use the roadmaps, phase pairing, contracts, critical path, cut list |
| [Backend roadmap](roadmaps/backend-roadmap.md) | Backend phases `B0`–`B13`: endpoints, data, jobs, security, tests, Definition of Done |
| [Frontend roadmap](roadmaps/frontend-roadmap.md) | Frontend phases `F0`–`F13`: screens, state, API calls, accessibility, tests, Definition of Done |
| [Interface design](design/spec.md) | Approved workspace layout, F1 editor and playground: mockups, states, shortcuts, focus order |
| [Specifications](specs/README.md) | Contracts written before the code that depends on them |
| [Development guide](guides/development.md) | Setting up, running and testing the project locally; adding a backend module |
| [Local operations](guides/operations.md) | Backups, monitoring, incident response and load tests |
| [Serial test](guides/rig-serial-test.md) | The Arduino Mega and the PLC runtime on Windows 11, before anything is wired; with a fallback |
| [Demonstration guide](guides/demo.md) | The proposal seminar demonstration: set-up, script with timings, what may be claimed, fallbacks |
| [Evaluation records](evaluation/README.md) | Results of checks made by hand or by long jobs, for example the CODESYS import |
| [Glossary](glossary.md) | PLC, automation and project terms |

## Conventions

- Documentation lives next to the code and changes in the same pull request as the code.
- Diagrams use [Mermaid](https://mermaid.js.org/) so they render on GitHub and stay diffable.
- Statements that have not been tested yet are marked **(unverified)** until a spike or test
  confirms them.
- Decisions are recorded as ADRs using the [MADR](https://adr.github.io/madr/) format; an ADR
  is never edited after acceptance except to change its status. A new ADR supersedes it.
