# Zoralogic

**Describe an industrial process in plain English. Get PLC logic that has been verified in
simulation before it touches hardware.**

Zoralogic turns a process description into IEC 61131-3 Structured Text with a matching ladder
diagram. Before anything is returned, the program is compiled and run against a simulated
plant, including injected faults such as a stuck sensor or an emergency stop pressed
mid-cycle. When a check fails, the agent reads the trace, fixes the program and tries again.
Verified programs can be exported in vendor-neutral formats or deployed to a controller after
a person approves the deployment on site.

> **Status:** early development (phase B0, project foundation). See the
> [roadmap index](docs/roadmaps/roadmap-index.md).

> **Safety:** generated programs are drafts for review by a qualified engineer. They are not
> certified for safety-critical use, and verification shows that a program behaved correctly
> in the confirmed scenarios, not that it is correct in every situation.

## How it works

```mermaid
flowchart LR
    U[Engineer] -->|process description| S[I/O spec<br/>confirmed by user]
    S --> G[Generate ladder model<br/>and Structured Text]
    G --> C[Compile<br/>STruC++]
    C -->|errors| G
    C --> V[Simulate with faults<br/>OpenPLC + plant model]
    V -->|failed checks| G
    V -->|all checks pass| R[Verified program,<br/>trace and report]
    R --> E[Export: ST, PLCopen XML]
    R --> D[Deploy after<br/>on-site approval]
```

The loop is capped (about five repair rounds). Safety rules, such as "the emergency stop
switches off every output", are fixed checks that the agent cannot edit.

## Repository layout

| Path | Contents |
| --- | --- |
| [`apps/web`](apps/web) | Next.js front end: prompt, spec review, ST editor, ladder view, plant view |
| [`apps/api`](apps/api) | FastAPI service: projects, runs, WebSocket streaming |
| [`apps/worker`](apps/worker) | Background worker that executes verification runs from the queue |
| [`packages/core`](packages/core) | Shared domain models, configuration and logging |
| [`packages/agent`](packages/agent) | AI provider adapters, agent tools and the verify-and-fix loop |
| [`packages/ladder`](packages/ladder) | Ladder model schema and the deterministic ladder-to-ST compiler |
| [`packages/simulator`](packages/simulator) | Plant simulation engine, component library and Modbus link |
| [`packages/plc`](packages/plc) | Adapters for the STruC++ compiler and the OpenPLC runtime |
| [`plants`](plants) | Reference plant definitions (motor, tank, wastewater treatment, …) |
| [`benchmark`](benchmark) | Evaluation tasks, expected behaviour and scoring |
| [`schemas`](schemas) | JSON Schemas shared by the back end and front end |
| [`firmware`](firmware) | Arduino Mega I/O firmware for the hardware rig |
| [`hardware`](hardware) | Wastewater treatment rig: wiring, parts and bench checklist |
| [`infra`](infra) | Container images and deployment configuration |
| [`docs`](docs) | Product, architecture, decisions (ADRs), roadmap and guides |

## Windows quick start

With uv, Node.js 22+, pnpm 10+ and Docker Desktop running Linux containers, run
`.\dev.bat` from PowerShell in the repository root. Open [Zoralogic](http://localhost:3000)
once ready. See [Windows setup and verification](docs/guides/development.md#windows-quick-start).

## Quick start

Requirements: Python 3.12+, [uv](https://docs.astral.sh/uv/), Node.js 22+,
[pnpm](https://pnpm.io/) 10+, Docker.

```sh
make setup        # install Python and JS dependencies, enable Git hooks
cp .env.example .env
make services     # start Postgres and Redis
make api          # http://localhost:8000/health
make web          # http://localhost:3000
make check        # lint, type-check and test everything
```

Full instructions, including running without `make`: [development guide](docs/guides/development.md).

## Documentation

- [Documentation index](docs/README.md)
- [Product overview](docs/product/overview.md)
- [Architecture overview](docs/architecture/overview.md)
- [Architecture decision records](docs/adr/README.md)
- [Roadmaps](docs/roadmaps/roadmap-index.md) (index, backend, frontend)
- [Contributing](CONTRIBUTING.md) and [security policy](SECURITY.md)

## Licence

Copyright © 2026 Ojutalayo Haneef Abiola. All rights reserved. No licence is granted to use,
copy or distribute this software. Third-party components keep their own licences.
