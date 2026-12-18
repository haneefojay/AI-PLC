# ADR-0007: Use a Redis job queue and a separate worker from the start

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

Verification runs take minutes, start containers and execute untrusted generated code. The
product will be opened to outside testers during and after the final-year project, so several
users will run verifications at once. Runs need concurrency limits, live progress, per-user
limits and isolation from the API process.

## Options considered

1. **In-process background tasks in the API.** Simplest; no new services. Does not survive
   restarts, cannot scale beyond one API process, and keeps untrusted workloads next to the
   API.
2. **Postgres as the queue.** Durable, no new service; no built-in pub/sub or rate limiting.
3. **Redis queue with a separate worker process.** Standard pattern; also provides pub/sub for
   live events and fast counters for rate and spend limits.

## Decision

Option 3. The API enqueues runs; one or more worker processes execute them; progress events
are published through Redis and forwarded to browsers over the API's WebSocket. Run state of
record is kept in Postgres. The number of workers sets run concurrency (one on a laptop).

The queue library (candidates include arq and Taskiq, both asyncio-native) is chosen when the
worker is implemented in B4, after checking maintenance status, and recorded in a follow-up
ADR. Redis is accessed through a small interface so the library can change.

*Follow-up:* [ADR-0015](0015-taskiq-redis-streams-queue.md) (2026-12-17) chose Taskiq with a Redis
Streams broker, decided in B3 because account emails need the queue before B4.

## Consequences

- Two more processes in local development (Redis and the worker); light enough for 8 GB.
- Scaling is adding workers or worker hosts, not redesigning.
- Redis 8's licence (AGPL-3.0 option) is acceptable for running it unmodified as a service;
  Valkey is a drop-in alternative if that changes.
