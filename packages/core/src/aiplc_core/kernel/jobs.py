"""The job queue (ADR-0007, ADR-0015). This is the only module that imports Taskiq.

- **Broker:** taskiq-redis ``RedisStreamBroker``: a Redis stream read through a consumer
  group. A message is acknowledged only after its task has finished, so a message held by a
  worker that died is reclaimed after ``idle_timeout`` and delivered again.
- **At-least-once:** every job handler must be idempotent.
- **Enqueue after commit:** callers enqueue only once their database transaction has committed.
- **Retries:** a failing job is retried with exponential backoff up to its ``max_attempts``;
  after the last attempt it is logged and written to a dead-letter sink, never dropped.
- **Timeouts:** every job has a time limit (Taskiq's ``timeout`` label).

Handlers are plain async functions ``handler(payload, context)``; they never see Taskiq.
"""

from __future__ import annotations

import asyncio
import json
import random
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import aclosing
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Protocol, cast

from redis import exceptions as redis_errors
from redis.asyncio import Redis
from taskiq import (
    AckableMessage,
    AsyncBroker,
    InMemoryBroker,
    TaskiqEvents,
    TaskiqMessage,
    TaskiqMiddleware,
)
from taskiq.acks import AcknowledgeType
from taskiq.cli.worker.args import WorkerArgs
from taskiq.cli.worker.run import run_worker as taskiq_run_worker
from taskiq.kicker import AsyncKicker
from taskiq.result import TaskiqResult
from taskiq.state import TaskiqState
from taskiq_redis import RedisStreamBroker

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.logging import get_logger
from aiplc_core.kernel.telemetry import report_failure

log = get_logger("aiplc.jobs")

STREAM = "aiplc:jobs"
CONSUMER_GROUP = "aiplc-workers"
DEAD_LETTER_STREAM = "aiplc:jobs:dead"
# A running job is never reclaimed before this; it must exceed every job's timeout.
IDLE_TIMEOUT_MS = 15 * 60 * 1000

# Verification runs have a stream and worker of their own (ADR-0016 section 3). Its reclaim
# timeout is derived from the run time limit cap (Settings.run_idle_timeout_effective_seconds).
RUN_STREAM = "aiplc:runs"
RUN_CONSUMER_GROUP = "aiplc-run-workers"
RUN_DEAD_LETTER_STREAM = "aiplc:runs:dead"
# Long runs have their own, so they never hold up the others (ADR-0020).
LONG_RUN_STREAM = "aiplc:long-runs"
LONG_RUN_CONSUMER_GROUP = "aiplc-long-run-workers"
LONG_RUN_DEAD_LETTER_STREAM = "aiplc:long-runs:dead"

Payload = dict[str, Any]


class PermanentJobError(Exception):
    """A failure that retrying cannot fix: the job goes straight to the dead-letter sink."""


@dataclass(frozen=True)
class JobSpec:
    name: str
    timeout_seconds: float
    max_attempts: int = 5
    base_delay_seconds: float = 2.0
    max_delay_seconds: float = 300.0

    def delay_for(self, attempt: int) -> float:
        """Backoff before attempt ``attempt + 1``, with up to 20 % jitter."""
        delay = min(self.base_delay_seconds * 2 ** (attempt - 1), self.max_delay_seconds)
        return delay * (1 + random.random() * 0.2)  # noqa: S311 - jitter, not security


class JobQueue(Protocol):
    async def enqueue(self, job: str, payload: Payload) -> None: ...


class DeadLetterSink(Protocol):
    async def put(self, entry: dict[str, str]) -> None: ...


class RedisDeadLetterSink:
    def __init__(
        self, redis_url: str, *, stream: str = DEAD_LETTER_STREAM, maxlen: int = 10_000
    ) -> None:
        self._redis_url = redis_url
        self._stream = stream
        self._maxlen = maxlen

    async def put(self, entry: dict[str, str]) -> None:
        redis: Redis = Redis.from_url(self._redis_url)  # pyright: ignore[reportUnknownMemberType]
        try:
            await redis.xadd(self._stream, entry, maxlen=self._maxlen, approximate=True)  # pyright: ignore[reportArgumentType]
        finally:
            await redis.aclose()


@dataclass
class MemoryDeadLetterSink:
    entries: list[dict[str, str]] = field(default_factory=list[dict[str, str]])

    async def put(self, entry: dict[str, str]) -> None:
        self.entries.append(entry)


Handler = Callable[[Payload, Any], Awaitable[None]]


class _RetryMiddleware(TaskiqMiddleware):
    """Retries with backoff, then dead-letters. (taskiq-redis brokers ignore delay labels.)"""

    def __init__(self, specs: dict[str, JobSpec], sink: DeadLetterSink) -> None:
        super().__init__()
        self._specs = specs
        self._sink = sink

    async def on_error(
        self,
        message: TaskiqMessage,
        result: TaskiqResult[Any],
        exception: BaseException,
    ) -> None:
        spec = self._specs.get(message.task_name)
        if spec is None:
            return
        attempt = int(message.labels.get("attempt", 1))
        permanent = isinstance(exception, PermanentJobError)
        if not permanent and attempt < spec.max_attempts:
            delay = spec.delay_for(attempt)
            log.warning(
                "job.retry",
                job=spec.name,
                job_id=message.task_id,
                attempt=attempt,
                max_attempts=spec.max_attempts,
                delay_seconds=round(delay, 1),
                error=type(exception).__name__,
            )
            # The original message stays unacknowledged while we wait: if this worker dies
            # now, the broker redelivers it, and the handler's idempotency absorbs the repeat.
            await asyncio.sleep(delay)
            kicker: AsyncKicker[Any, Any] = AsyncKicker(
                task_name=message.task_name, broker=self.broker, labels=message.labels
            )
            await kicker.with_labels(attempt=attempt + 1).kiq(*message.args, **message.kwargs)
            return
        log.error(
            "job.dead_letter",
            job=spec.name,
            job_id=message.task_id,
            attempt=attempt,
            error=type(exception).__name__,
            permanent=permanent,
        )
        report_failure("worker.dead_letter", exception)
        await self._sink.put(
            {
                "job": spec.name,
                "job_id": message.task_id,
                "attempts": str(attempt),
                "error": f"{type(exception).__name__}: {exception}"[:1000],
                "failed_at": datetime.now(UTC).isoformat(),
                # Payloads hold ids and sealed blobs only, never plaintext secrets.
                "kwargs": json.dumps(message.kwargs, default=str)[:10_000],
            }
        )


class TaskiqJobQueue:
    """``JobQueue`` on a Taskiq broker. Build one per process; register every job before use."""

    def __init__(self, broker: AsyncBroker, sink: DeadLetterSink) -> None:
        self.broker = broker
        self._specs: dict[str, JobSpec] = {}
        self._context: Any = None
        broker.add_middlewares(_RetryMiddleware(self._specs, sink))

    def register(self, spec: JobSpec, handler: Handler) -> None:
        if spec.name in self._specs:
            raise ValueError(f"job {spec.name!r} is already registered")
        self._specs[spec.name] = spec

        async def run(payload: Payload) -> None:
            await handler(payload, self._context)

        run.__name__ = spec.name.replace(".", "_")
        self.broker.register_task(run, task_name=spec.name, timeout=spec.timeout_seconds)

    def handles(self, job: str) -> bool:
        return job in self._specs

    def set_context(self, context: Any) -> None:
        """What handlers receive as their second argument (built at worker start-up)."""
        self._context = context

    def on_worker_startup(self, hook: Callable[[], Awaitable[None]]) -> None:
        async def _run(_state: TaskiqState) -> None:
            await hook()

        self.broker.add_event_handler(TaskiqEvents.WORKER_STARTUP, _run)

    def on_worker_shutdown(self, hook: Callable[[], Awaitable[None]]) -> None:
        async def _run(_state: TaskiqState) -> None:
            await hook()

        self.broker.add_event_handler(TaskiqEvents.WORKER_SHUTDOWN, _run)

    async def enqueue(self, job: str, payload: Payload) -> None:
        task = self.broker.find_task(job) if job in self._specs else None
        if task is None:
            raise ValueError(f"unknown job {job!r}")
        # The task's own labels (its timeout) travel with the message, plus the attempt count.
        await task.kicker().with_labels(attempt=1).kiq(payload=payload)

    async def startup(self) -> None:
        await self.broker.startup()

    async def shutdown(self) -> None:
        await self.broker.shutdown()

    async def wait_all(self) -> None:
        """Tests: wait for every job started on the in-memory broker (including retries)."""
        broker = self.broker
        if isinstance(broker, InMemoryBroker):
            while broker._running_tasks:  # pyright: ignore[reportPrivateUsage]
                await broker.wait_all()
                # Finished tasks leave the set through done-callbacks, which need a loop turn.
                await asyncio.sleep(0)


class QueueRouter:
    """A ``JobQueue`` over several queues: each job goes to the queue it is registered on."""

    def __init__(self, *queues: TaskiqJobQueue) -> None:
        # The same queue may be passed twice (tests use one memory queue for everything).
        self._queues = list(dict.fromkeys(queues))

    async def enqueue(self, job: str, payload: Payload) -> None:
        for queue in self._queues:
            if queue.handles(job):
                await queue.enqueue(job, payload)
                return
        raise ValueError(f"unknown job {job!r}")


class _ResilientStreamBroker(RedisStreamBroker):
    """Keep Taskiq's receiver alive when a blocking Redis read loses its connection."""

    async def _poll(self) -> AsyncGenerator[AckableMessage, None]:
        """Poll our single stream, also reclaiming after an empty blocking read.

        XAUTOCLAIM moves each pending entry atomically. Keep its cursor so a long
        busy prefix cannot strand an older message beyond the first page.
        """
        cursor = b"0-0"
        async with Redis(connection_pool=self.connection_pool) as client:
            while True:
                fresh = await client.xreadgroup(
                    self.consumer_group_name,
                    self.consumer_name,
                    {self.queue_name: ">"},
                    count=self.count,
                    block=self.block,
                )
                # RESP2 returns pairs. Redis also types the optional RESP3 map.
                batches = cast(list[tuple[bytes, list[tuple[bytes, dict[bytes, bytes]]]]], fresh)
                for _, batch in batches:
                    for key, fields in batch:
                        yield AckableMessage(
                            data=fields[b"data"],
                            ack=self._ack_generator(key.decode(), self.queue_name),
                        )
                claimed = await client.xautoclaim(
                    self.queue_name,
                    self.consumer_group_name,
                    self.consumer_name,
                    self.idle_timeout,
                    start_id=cursor,
                    count=self.unacknowledged_batch_size,
                )
                cursor = claimed[0]
                for key, fields in claimed[1]:
                    yield AckableMessage(
                        data=fields[b"data"], ack=self._ack_generator(key.decode(), self.queue_name)
                    )

    async def listen(self) -> AsyncGenerator[AckableMessage, None]:
        delay = 1
        while True:
            try:
                async with aclosing(self._poll()) as messages:
                    async for message in messages:
                        delay = 1
                        yield message
                return
            except (redis_errors.AuthenticationError, redis_errors.AuthorizationError):
                raise
            except (redis_errors.TimeoutError, redis_errors.ConnectionError) as exc:
                # Only resume consumption. Taskiq still owns acknowledgements and pending jobs.
                log.warning(
                    "queue.read_retry",
                    stream=self.queue_name,
                    error=type(exc).__name__,
                    delay_seconds=delay,
                )
                await asyncio.sleep(delay)
                delay = min(delay * 2, 30)


def create_redis_queue(
    settings: Settings,
    *,
    stream: str = STREAM,
    consumer_group: str = CONSUMER_GROUP,
    dead_letter_stream: str = DEAD_LETTER_STREAM,
    idle_timeout_ms: int = IDLE_TIMEOUT_MS,
    read_count: int = 100,
) -> TaskiqJobQueue:
    broker = _ResilientStreamBroker(
        settings.redis_url,
        queue_name=stream,
        consumer_group_name=consumer_group,
        # Read from the start of the stream when the group is first created, so jobs enqueued
        # before any worker ever ran are not skipped.
        consumer_id="0",
        idle_timeout=idle_timeout_ms,
        maxlen=100_000,
        unacknowledged_lock_timeout=30,
        xread_count=read_count,
        unacknowledged_batch_size=read_count,
    )
    return TaskiqJobQueue(
        broker, RedisDeadLetterSink(settings.redis_url, stream=dead_letter_stream)
    )


def create_run_queue(settings: Settings) -> TaskiqJobQueue:
    """The run stream: one message read at a time, reclaimed only after the longest run."""
    return create_redis_queue(
        settings,
        stream=RUN_STREAM,
        consumer_group=RUN_CONSUMER_GROUP,
        dead_letter_stream=RUN_DEAD_LETTER_STREAM,
        idle_timeout_ms=settings.run_idle_timeout_effective_seconds * 1000,
        read_count=1,
    )


def create_long_run_queue(settings: Settings) -> TaskiqJobQueue:
    return create_redis_queue(
        settings,
        stream=LONG_RUN_STREAM,
        consumer_group=LONG_RUN_CONSUMER_GROUP,
        dead_letter_stream=LONG_RUN_DEAD_LETTER_STREAM,
        idle_timeout_ms=settings.long_run_idle_timeout_seconds * 1000,
        read_count=1,
    )


def create_memory_queue(
    sink: DeadLetterSink | None = None, *, await_inplace: bool = False
) -> TaskiqJobQueue:
    """Tests and local tools: jobs run in this process (inline with ``await_inplace``)."""
    broker = InMemoryBroker(propagate_exceptions=False, await_inplace=await_inplace)
    return TaskiqJobQueue(broker, sink or MemoryDeadLetterSink())


def run_worker(
    broker_path: str,
    *,
    workers: int = 1,
    max_async_tasks: int = 100,
    shutdown_timeout: float = 30,
    wait_tasks_timeout: float | None = None,
) -> int:
    """Run Taskiq worker processes for the broker at ``module:attribute``.

    The run worker passes ``max_async_tasks=1``: one run at a time, nothing prefetched.
    """
    args = WorkerArgs(
        broker=broker_path,
        modules=[],
        workers=workers,
        ack_type=AcknowledgeType.WHEN_SAVED,
        configure_logging=False,
        shutdown_timeout=shutdown_timeout,
        max_async_tasks=max_async_tasks,
        max_prefetch=0,
        wait_tasks_timeout=wait_tasks_timeout,
    )
    return taskiq_run_worker(args) or 0
