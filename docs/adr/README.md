# Architecture decision records

Format: [MADR](https://adr.github.io/madr/), lightweight. Copy [`0000-template.md`](0000-template.md)
for a new record and add it to the table.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-monorepo-with-uv-and-pnpm.md) | Use one monorepo with uv and pnpm workspaces | Accepted |
| [0003](0003-strucpp-and-openplc-runtime.md) | Compile with STruC++ and execute on OpenPLC Runtime v4, behind adapters | Accepted, subject to the B1 validation spike |
| [0004](0004-plants-as-modbus-slaves.md) | Model every plant as a Modbus slave polled by the PLC | Proposed (to validate in B1) |
| [0005](0005-ladder-model-as-generation-target.md) | Generate a ladder model and compile it to Structured Text deterministically | Proposed |
| [0006](0006-own-agent-loop-over-provider-sdks.md) | Write our own agent loop over the providers' SDKs instead of an agent framework | Accepted |
| [0007](0007-redis-job-queue-and-separate-worker.md) | Use a Redis job queue and a separate worker from the start | Accepted |
| [0008](0008-verification-levels-for-general-processes.md) | Verify arbitrary processes at three levels | Proposed |
| [0009](0009-deploy-through-runtime-adapter.md) | Deploy through the runtime adapter with on-site approval; defer the remote bridge | Accepted |
| [0010](0010-product-grade-baseline.md) | Build a product-grade baseline from the start | Accepted |
| [0011](0011-hardwired-emergency-stop-on-reference-rig.md) | Hardwire the emergency stop on the reference rig | Accepted |
| [0012](0012-ai-provider-chosen-by-benchmark.md) | Choose the AI model by benchmark behind a swappable provider interface | Accepted |
