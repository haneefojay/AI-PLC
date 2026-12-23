# ADR-0016: Run each verification in a network-less sandbox pair, keep traces in Postgres, and give runs their own queue and worker

- **Status:** Accepted (2026-12-18)
- **Date:** 2026-12-18
- **Deciders:** Ojutalayo Haneef Abiola
- **Related:** [ADR-0003](0003-strucpp-and-openplc-runtime.md) (toolchain),
  [ADR-0004](0004-plants-as-modbus-slaves.md) (plants as Modbus slaves),
  [ADR-0007](0007-redis-job-queue-and-separate-worker.md) and
  [ADR-0015](0015-taskiq-redis-streams-queue.md) (queue), [ADR-0010](0010-product-grade-baseline.md)
  (isolation), [ADR-0017](0017-modular-monolith-backend.md) (modules)
- **Evidence:** [spike B4](../spikes/b4-run-sandbox.md)

## Context

B4 runs user-written Structured Text against a reference plant, with injected faults, and reports
whether it passed. B5's agent then runs generated code the same way, many times per request. The
program is untrusted. The report is the product's promise: a defect here means "verified" for
logic that is not (roadmap index §5).

Until B4 there is no isolation per run:

- Every verification uses one long-lived runtime container from `compose.yaml`.
- The plant's Modbus slave runs inside the calling process. The runtime reaches it through
  `host.docker.internal`, so the runtime container has a route to the host.

Three questions were left to this ADR:

1. How a run is sandboxed.
2. Where traces are stored.
3. How run jobs are queued, given that ADR-0015's single stream has one reclaim timeout
   (15 minutes) for all jobs.

Facts that shape the answer:

- **A scenario runs in real time.** The runtime has a real scan cycle, so a 20 s scenario takes
  20 s. Reference plants have 3 to 4 scenarios, so one run takes about 1 to 1.5 minutes.
- **The runtime image is upstream's**, pinned by digest (ADR-0003). Its start script refuses
  non-root users. The spike shows the runtime itself runs non-root and read-only once it is
  started directly with tmpfs mounts for the paths it writes.
- **A runtime and its plant must share a network** for Modbus (ADR-0004). The simulator engine
  (`aiplc_simulator`) is our code and is trusted. The runtime executes the user's program and is
  not trusted.
- **Trace size.** About 50 to 100 KB of JSON per scenario today. At most about 10 MB by the
  bounds of `trace-format.md` §6 (12,000 samples × 200 signals).
- **One developer, an 8 GB laptop**, one run at a time locally. The hosted beta adds workers
  later (B12).

## Options considered

### Sandbox

1. **A fresh runtime per run, simulator still in the worker.** Least code. Rejected: the runtime
   needs a route to the worker host, so there is egress from the sandbox and the §5 "sandbox
   isolation" row cannot pass.
2. **A per-run internal Docker network** (`docker network create --internal`) holding a runtime
   container and a simulator container. Isolation comparable to option 3, but with a network to
   create, name, reap and leak, and a bridge interface in both containers.
3. **A sandbox pair sharing one network namespace with no interfaces but loopback.** A trusted
   driver container (`--network none`) runs the plant. The untrusted runtime joins its namespace
   (`--network container:<driver>`). Nothing to create but two containers. The isolation is the
   absence of an interface, not a firewall rule.

### Trace storage

1. **Compressed in Postgres.** One store, one transaction, one backup.
2. **Object storage** (MinIO locally, S3-compatible when hosted) with keys in Postgres. Scales
   better for very large traces. Adds a service and a write that is not part of the outcome's
   transaction.

### Run queue

1. **The shared stream with an in-process semaphore.** Fewer processes. A run waiting on the
   semaphore holds its message and counts towards its idle time. Email retries after a crash
   wait as long as the longest run.
2. **A stream of its own, consumed by a dedicated run-worker process**, one task at a time.

## Decision

Sandbox option 3, trace option 1, queue option 2, under the rules below.

### 1. The sandbox pair

- **One pair per run.** It is created when the run is claimed and reused for every scenario of
  the run (and, from B5, every round of an agent run). It is torn down when the run ends, in a
  `finally` block, whatever the outcome.
- **The runtime is reset between scenarios.** The driver stops it, uploads the same package
  again (a fresh build and library load, so every variable starts from its initial value), and
  starts it.
- **Trust boundary.**
  - **The driver is the trusted side.** It is our image (`aiplc/sandbox`: `aiplc_simulator`
    and the runtime adapter of `aiplc_plc`). It runs the plant engine, the Modbus slave and the
    runtime adapter.
  - **The runtime container is the untrusted side.** It executes the user's program.
  - The driver listens only on the Modbus port, on loopback. **Modbus parsing in the driver is
    the one surface the untrusted side can reach**, and is reviewed as such.
- **Hardening, on both containers:**
  - non-root (uid 10001);
  - read-only root filesystem, with tmpfs mounts only where needed (the runtime's are listed in
    the spike);
  - `--cap-drop ALL`, `--security-opt no-new-privileges` and the default seccomp profile;
  - memory, CPU and PID limits, and a hard wall-clock timeout enforced by the worker;
  - images pinned by digest: the runtime is unmodified upstream, and only its start command and
    mounts are ours.
- **Per-run secrets.** The worker generates the runtime's admin credentials and a self-signed
  TLS certificate for each run. The driver bootstraps the runtime with them and verifies the
  certificate. Nothing is reused between runs.
- **Labels.** Both containers carry `io.zoralogic.run=<run id>`, `io.zoralogic.attempt` and
  `io.zoralogic.worker`. The reaper finds them by label. *Added in B9:* `io.zoralogic.installation`, made from the
  address of the database. The reaper touches only its own installation's containers, so tests or a second
  installation on the same machine cannot end a long run.
- **Protocol.** The worker talks to the driver over stdin and stdout, one JSON object per line:
  - Logs go to stderr.
  - The worker sends the job (plant, scenarios, compiled program, per-run secrets) and reads
    events (ready, live samples, scenario done, trace chunks).
  - Every line has a maximum size, and a longer line is a protocol error.
  - A trace comes back in chunks with its SHA-256. A file in a mounted tmpfs is the fallback if
    chunking measures badly.
  - Specified in [`sandbox-protocol.md`](../specs/sandbox-protocol.md).
- **The worker re-judges every trace.** It recomputes the assertion and safety-rule results
  from the trace's samples with `aiplc_simulator.evaluation` and stores its own results. A
  disagreement with the driver's results ends the run `error`. A trace can never vouch for
  itself.
- **Compilation** stays in the existing compiler sandbox (`--network none`, read-only, non-root),
  run by the worker before the pair starts.
- **Isolation tests** run from inside the runtime container: no DNS, no egress, the host and
  other runs unreachable, no Docker socket. A worker killed mid-run leaves containers that the
  reaper removes by label, and the run ends `error`.
- **Measured** (spike, cloud container): pair start-up 2.0 to 2.4 s, teardown 0.1 s, upload and
  build 1.6 s. Laptop figures and the reset time are recorded in B4's Implementation notes.

### 2. Traces in Postgres

- **Why: integrity, not hardware.** The trace is the evidence for the verdict, so:
  - It is written **in the same transaction as the outcome**. There is no passed run without
    its trace and no orphaned file.
  - It is restored by the same backup.
  - It is covered by the same tenant checks and the same account deletion.
- **Format.** Gzip from the standard library (no new dependency), stored as `bytea` in
  `run_traces`, one row per (run, scenario).
- **Integrity.** A **SHA-256 over the canonical, uncompressed JSON** (sorted keys, no
  whitespace) is shown in the report's provenance and **checked on every read**. A mismatch is
  an error and the trace is never served.
- **Immutability.** `run_traces` rows are immutable by database trigger, for every caller,
  platform staff included.
- **Size.** A trace over the `trace-format.md` bound ends the run `error` and is not stored.
- **Reads.** Run lists and reports never load trace bytes. Compressed and uncompressed sizes
  are stored for B12 retention and deletion and B13 storage reporting.
- **Interface.** `TraceStore` with `save` (returns the hash), `load` and `delete`, keyed by run
  and scenario. Object storage is the path for cost at scale, behind the same interface.
- **Serving.** The API serves the stored gzip bytes with `Content-Encoding: gzip` when the
  client accepts it, and decompresses otherwise.

### 3. Runs get their own stream and worker

- **Their own stream** (`aiplc:runs`, consumer group `aiplc-run-workers`), consumed by a
  **dedicated run-worker process** that takes one task at a time with no prefetch. Reasons:
  - Runs and emails need different timeouts.
  - Only the run worker gets the Docker socket; the email worker never has it.
  - Run capacity on each server equals the number of run workers (ADR-0007).
- **Claim before work.** The executor claims the run in Postgres with a conditional update
  (`queued → compiling`, recording the worker id and the attempt) before it does anything. A
  message whose run is already running, finished or cancelled is acknowledged and dropped.
  This makes ADR-0015's at-least-once delivery safe.
- **Acknowledge only after the final state is committed.**
- **Timeouts.** Each run gets a time limit computed from its plant's scenarios, capped by a
  setting. The run stream's idle (reclaim) timeout is derived from the cap plus a margin. The
  run worker refuses to start if the idle timeout is not larger. B5 raises both for agent runs.
- **A lost worker never yields a result.** The executor writes a heartbeat. A periodic job marks
  runs with a stale heartbeat, or past their limit, `error` (`worker_lost`). A redelivered
  message for such a run is dropped by the claim rule. Runs are never re-executed automatically.
- **Shutdown.** On SIGTERM the run worker finishes the current run within a grace period or ends
  it `error`, and always tears down its sandbox.
- **Maintenance** (re-enqueue runs stuck in `queued`, reap orphaned sandboxes, expire stale runs)
  runs every minute inside the run worker. Each step is idempotent, so several run workers can
  run it.

## Consequences

- **Easier.** The §5 isolation, no-false-pass and determinism rows have a concrete mechanism and
  tests. The trace is part of the outcome's transaction. Emails are never stuck behind a run. B5
  reuses the pair across rounds.
- **Harder.**
  - A new image (`aiplc/sandbox`) to build, pin and scan.
  - A second worker process (about 100 MB locally).
  - The runtime's write paths are a contract with the sandbox, re-checked on every runtime
    upgrade (the spike's probe).
  - Postgres grows with traces. B12 sets retention and decides when object storage is worth it.
- **Hosting (B12).** The run worker needs a Docker host. A socket proxy limited to the calls the
  sandbox makes, or rootless Docker, is a B12 decision and a Candidate here.
- **We would know this was wrong** if:
  - pair start-up or reset times make agent rounds too slow (B5 measures it);
  - traces make Postgres backups or storage cost a problem (move behind `TraceStore`);
  - a runtime upgrade can no longer run read-only and non-root (stop and decide, as this ADR
    did).
