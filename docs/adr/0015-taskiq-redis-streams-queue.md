# ADR-0015: Use Taskiq with a Redis Streams broker behind our JobQueue interface

- **Status:** Accepted
- **Date:** 2026-12-17 (decided in B3; reserved for B4)
- **Deciders:** Ojutalayo Haneef Abiola

## Context

[ADR-0007](0007-redis-job-queue-and-separate-worker.md) chose a Redis job queue and a separate
worker and left the library to a follow-up ADR in B4. B3 needs the queue first: account emails
(verification, password reset, invitations) are sent by the worker so that API requests never
wait on SMTP ([ADR-0013](0013-own-authentication-service.md)). B4 then runs verification jobs on
the same queue.

A job must not be lost when a worker crashes, and must not do its work twice when it is
delivered twice.

## Options considered

1. **arq.** Simple and widely used, asyncio-native. Rejected: its README declares it in
   maintenance-only mode (latest release 0.28.0, April 2026), a weak base for B4's run engine.
2. **An own queue on Redis Streams.** No dependency and full control. Rejected for now: more
   code to own (consumer groups, reclaiming, retries, dead letters) with no product advantage.
   It stays possible later behind the same interface.
3. **Taskiq with taskiq-redis.** Asyncio-native, MIT, actively released (taskiq 0.13.0,
   taskiq-redis 1.2.4, September 2026), an in-memory broker for tests, per-task timeouts and
   middleware hooks.

## Decision

Option 3, under these rules:

1. **`RedisStreamBroker`**, not the list broker. Messages are read through a consumer group
   and acknowledged only after the task has finished; a message left unacknowledged by a worker
   that died is reclaimed (`XAUTOCLAIM`) after an idle timeout and delivered again.
2. **Behind our `JobQueue` interface** (ADR-0007). Only `aiplc_core.jobs` imports `taskiq`;
   replacing the library means changing that one module.
3. **At-least-once delivery, so every task is idempotent.** Emails carry a send key per
   (user, purpose, token), recorded in Postgres; a redelivered message never sends a second
   email. B4's run task checks the run's state in Postgres before it does anything.
4. **Postgres is the source of truth, not the queue.** Work is enqueued only after the database
   transaction commits. A failed enqueue after commit is recoverable: users can request a new
   verification or reset email. B4 adds a periodic sweeper that re-enqueues work stuck in
   `queued`.
5. **Per-task timeouts, retries with exponential backoff and a maximum attempt count.** After
   the last attempt a task is logged and written to a dead-letter stream for inspection, never
   dropped silently. (taskiq-redis brokers ignore the retry middleware's delay label, so
   retries use our own small middleware.)
6. **Tests** use Taskiq's in-memory broker; one integration test runs against real Redis.
7. **Exact pins** for `taskiq` and `taskiq-redis` (both pre-1.0; upgraded deliberately),
   recorded in [`third-party.md`](../architecture/third-party.md).

## Consequences

- One worker process serves both email (B3) and runs (B4); run concurrency stays the number of
  workers (ADR-0007).
- Idempotency is a rule for every task, checked in review and tests.
- Reclaim after a crash waits for the idle timeout; tasks with long time limits (B4 runs) set
  the idle timeout above their time limit so a running task is never stolen.
- If Taskiq stalls or breaks compatibility, the replacement is confined to `aiplc_core.jobs`.
