# Documentation

| Section | What it covers |
| --- | --- |
| [Product overview](product/overview.md) | Problem, users, scope, success criteria and safety position |
| [Architecture overview](architecture/overview.md) | System context, containers, the verification loop, data flow and security model |
| [Architecture decision records](adr/README.md) | Why the main technical choices were made, one decision per record |
| [Roadmap](roadmap.md) | Milestones, exit criteria and what is cut first if time runs short |
| [Specifications](specs/README.md) | Contracts written before the code that depends on them |
| [Development guide](guides/development.md) | Setting up, running and testing the project locally |
| [Glossary](glossary.md) | PLC, automation and project terms |

## Conventions

- Documentation lives next to the code and changes in the same pull request as the code.
- Diagrams use [Mermaid](https://mermaid.js.org/) so they render on GitHub and stay diffable.
- Statements that have not been tested yet are marked **(unverified)** until a spike or test
  confirms them.
- Decisions are recorded as ADRs using the [MADR](https://adr.github.io/madr/) format; an ADR
  is never edited after acceptance except to change its status. A new ADR supersedes it.
