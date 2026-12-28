"""The job queue (ADR-0015): retries with backoff, dead letters, and a real Redis stream."""

import asyncio
import uuid
from collections.abc import AsyncIterator
from typing import Any
from unittest.mock import AsyncMock, call, patch

import pytest
from redis import exceptions as redis_errors
from redis.asyncio import Redis

# This test exercises the Taskiq implementation itself, so it may see Taskiq's message type.
from taskiq import AckableMessage
from taskiq_redis import RedisStreamBroker

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.jobs import (
    CONSUMER_GROUP,
    JobSpec,
    MemoryDeadLetterSink,
    PermanentJobError,
    create_memory_queue,
    create_redis_queue,
    create_run_queue,
)

FAST = JobSpec(name="test.job", timeout_seconds=5, max_attempts=3, base_delay_seconds=0.01)


class Flaky:
    def __init__(self, failures: int, error: type[Exception] = RuntimeError) -> None:
        self.failures = failures
        self.error = error
        self.calls: list[tuple[dict[str, Any], Any]] = []

    async def __call__(self, payload: dict[str, Any], context: Any) -> None:
        self.calls.append((payload, context))
        if len(self.calls) <= self.failures:
            raise self.error("boom")


async def run_one(handler: Flaky) -> MemoryDeadLetterSink:
    sink = MemoryDeadLetterSink()
    queue = create_memory_queue(sink)
    queue.register(FAST, handler)
    queue.set_context("ctx")
    await queue.startup()
    await queue.enqueue("test.job", {"n": 1})
    await queue.wait_all()
    await queue.shutdown()
    return sink


async def test_a_failing_job_is_retried_until_it_succeeds() -> None:
    handler = Flaky(failures=2)
    sink = await run_one(handler)
    assert len(handler.calls) == 3
    assert handler.calls[0] == ({"n": 1}, "ctx")
    assert sink.entries == []


async def test_after_the_last_attempt_the_job_is_dead_lettered_not_dropped() -> None:
    handler = Flaky(failures=99)
    sink = await run_one(handler)
    assert len(handler.calls) == FAST.max_attempts
    (entry,) = sink.entries
    assert entry["job"] == "test.job"
    assert entry["attempts"] == "3"
    assert "RuntimeError" in entry["error"]


async def test_permanent_errors_skip_the_retries() -> None:
    handler = Flaky(failures=99, error=PermanentJobError)
    sink = await run_one(handler)
    assert len(handler.calls) == 1
    assert len(sink.entries) == 1


async def test_unknown_and_duplicate_jobs_are_refused() -> None:
    queue = create_memory_queue()
    queue.register(FAST, Flaky(0))
    with pytest.raises(ValueError, match="already registered"):
        queue.register(FAST, Flaky(0))
    with pytest.raises(ValueError, match="unknown job"):
        await queue.enqueue("nope", {})


def test_backoff_grows_and_is_capped() -> None:
    spec = JobSpec(name="x", timeout_seconds=1, base_delay_seconds=2, max_delay_seconds=10)
    assert 2 <= spec.delay_for(1) <= 2.4
    assert 4 <= spec.delay_for(2) <= 4.8
    assert 10 <= spec.delay_for(10) <= 12


@pytest.mark.parametrize("runs", [False, True])
async def test_stream_resumes_after_transient_read_errors(runs: bool) -> None:
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    queue = create_run_queue(settings) if runs else create_redis_queue(settings)
    message = AckableMessage(data=b"payload", ack=AsyncMock())
    events = iter(
        [
            redis_errors.TimeoutError(),
            redis_errors.ConnectionError(),
            message,
            redis_errors.TimeoutError(),
            redis_errors.AuthenticationError(),
        ]
    )

    async def reads(_: RedisStreamBroker) -> AsyncIterator[AckableMessage]:
        for event in events:
            if isinstance(event, Exception):
                raise event
            yield event

    with (
        patch.object(type(queue.broker), "_poll", reads),
        patch.object(asyncio, "sleep", new_callable=AsyncMock) as sleep,
    ):
        listener = queue.broker.listen()
        assert await anext(listener) is message
        with pytest.raises(redis_errors.AuthenticationError):
            await anext(listener)
        assert sleep.await_args_list == [call(1), call(2), call(1)]


# --- one real Redis Streams round trip (ADR-0015 rule 6) -------------------------------------


@pytest.fixture
async def redis(redis_url: str) -> AsyncIterator[Redis]:
    client: Redis = Redis.from_url(redis_url)  # pyright: ignore[reportUnknownMemberType]
    yield client
    await client.aclose()


async def test_redis_stream_delivers_and_acknowledges_only_when_told(
    redis_url: str, redis: Redis
) -> None:
    stream = f"aiplc:test-jobs:{uuid.uuid4().hex}"
    queue = create_redis_queue(Settings(_env_file=None, redis_url=redis_url), stream=stream)  # type: ignore[call-arg]
    queue.register(FAST, Flaky(0))
    await queue.startup()
    try:
        await queue.enqueue("test.job", {"user": "u1"})
        listener = queue.broker.listen()
        message = await anext(listener)
        assert isinstance(message, AckableMessage)
        decoded = queue.broker.formatter.loads(message.data)
        assert decoded.task_name == "test.job"
        assert decoded.kwargs == {"payload": {"user": "u1"}}
        # Labels travel as strings through Redis; the retry middleware parses them.
        assert int(decoded.labels["attempt"]) == 1
        assert float(decoded.labels["timeout"]) == 5

        # Read but not acknowledged: still pending, so a crashed worker's job is reclaimable.
        pending = await redis.xpending(stream, CONSUMER_GROUP)
        assert pending["pending"] == 1
        ack = message.ack
        assert ack is not None
        result = ack()
        if result is not None:
            await result
        pending = await redis.xpending(stream, CONSUMER_GROUP)
        assert pending["pending"] == 0
        await listener.aclose()
    finally:
        await queue.shutdown()
        await redis.delete(stream)


async def test_idle_pending_message_reclaimed_without_new_traffic(
    redis_url: str, redis: Redis
) -> None:
    stream = f"test:idle:{uuid.uuid4()}"
    queue = create_redis_queue(
        Settings(_env_file=None, redis_url=redis_url),  # type: ignore[call-arg]
        stream=stream,
        idle_timeout_ms=100,
    )  # type: ignore[call-arg]
    queue.register(FAST, Flaky(0))
    await queue.startup()
    listener = queue.broker.listen()
    try:
        await queue.enqueue("test.job", {"user": "test"})
        first = await anext(listener)
        await listener.aclose()
        listener = queue.broker.listen()
        recovered = await asyncio.wait_for(anext(listener), timeout=6)
        assert isinstance(first, AckableMessage) and isinstance(recovered, AckableMessage)
        assert first.data == recovered.data
        assert recovered.ack
        done = recovered.ack()
        if done is not None:
            await done
        assert (await redis.xpending(stream, CONSUMER_GROUP))["pending"] == 0
    finally:
        await listener.aclose()
        await queue.shutdown()
        await redis.delete(stream)
