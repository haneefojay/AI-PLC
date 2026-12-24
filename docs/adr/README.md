# Architecture decision records

Format: [MADR](https://adr.github.io/madr/), lightweight. Copy [`0000-template.md`](0000-template.md)
for a new record and add it to the table.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-monorepo-with-uv-and-pnpm.md) | Use one monorepo with uv and pnpm workspaces | Accepted |
| [0003](0003-strucpp-and-openplc-runtime.md) | Compile with STruC++ and execute on OpenPLC Runtime v4, behind adapters | Accepted (validated in B1) |
| [0004](0004-plants-as-modbus-slaves.md) | Model every plant as a Modbus slave polled by the PLC | Accepted (validated in B1) |
| [0005](0005-ladder-model-as-generation-target.md) | Generate a ladder model and compile it to Structured Text deterministically | Accepted (B6) |
| [0006](0006-own-agent-loop-over-provider-sdks.md) | Write our own agent loop over the providers' SDKs instead of an agent framework | Accepted |
| [0007](0007-redis-job-queue-and-separate-worker.md) | Use a Redis job queue and a separate worker from the start | Accepted |
| [0008](0008-verification-levels-for-general-processes.md) | Verify arbitrary processes at three levels | Accepted for level 1, proposed for level 2 |
| [0009](0009-deploy-through-runtime-adapter.md) | Deploy through the runtime adapter with on-site approval; defer the remote bridge | Accepted |
| [0010](0010-product-grade-baseline.md) | Build a product-grade baseline from the start | Accepted (authentication bullet superseded by 0013) |
| [0011](0011-hardwired-emergency-stop-on-reference-rig.md) | Hardwire the emergency stop on the reference rig | Accepted |
| [0012](0012-ai-provider-chosen-by-benchmark.md) | Choose the AI model by benchmark behind a swappable provider interface | Accepted |
| [0013](0013-own-authentication-service.md) | Run our own authentication service inside the API | Accepted |
| [0014](0014-sqlalchemy-and-alembic.md) | Access Postgres with SQLAlchemy 2 and migrate with Alembic | Accepted |
| [0015](0015-taskiq-redis-streams-queue.md) | Use Taskiq with a Redis Streams broker behind our JobQueue interface | Accepted |
| [0016](0016-run-sandbox-and-trace-storage.md) | Run each verification in a network-less sandbox pair, keep traces in Postgres, and give runs their own queue and worker | Accepted |
| [0017](0017-modular-monolith-backend.md) | Organise the backend as a modular monolith | Accepted |
| [0018](0018-platform-administration.md) | Give the Zoralogic team a platform administration console, built as its own module and phase | Accepted |
| [0019](0019-record-internal-values-for-display.md) | Record a ladder's internal values for display only | Accepted |
| [0020](0020-verify-rig-times-in-real-time.md) | Verify the rig's real process times in real time, as a long run on a plant of its own | Accepted |
| [0021](0021-deploy-on-site-with-a-fail-safe-board.md) | Deploy from a site instance, approve with a one-time code, and let the I/O board fail safe by itself | Accepted |
