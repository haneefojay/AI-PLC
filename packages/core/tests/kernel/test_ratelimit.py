"""Redis rate limiter: sliding windows and progressive failure backoff (auth.md §8)."""

# redis-py's KEYS and DELETE are loosely typed; these tests inspect raw keys.
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false

from collections.abc import AsyncIterator

import pytest
from redis.asyncio import Redis

from aiplc_core.kernel.ratelimit import Backoff, RateLimiter, Window


@pytest.fixture
async def limiter(redis_url: str) -> AsyncIterator[tuple[RateLimiter, Redis]]:
    redis: Redis = Redis.from_url(redis_url)  # pyright: ignore[reportUnknownMemberType]
    yield RateLimiter(redis), redis
    await redis.aclose()


async def test_sliding_window(limiter: tuple[RateLimiter, Redis]) -> None:
    rl, _ = limiter
    window = Window(limit=3, seconds=60)
    for _ in range(3):
        assert await rl.hit("scope", "key", window) is None
    retry = await rl.hit("scope", "key", window)
    assert retry is not None and 0 < retry <= 60
    # Keys and scopes are independent.
    assert await rl.hit("scope", "other", window) is None
    assert await rl.hit("other", "key", window) is None


async def test_backoff_is_progressive_and_capped(limiter: tuple[RateLimiter, Redis]) -> None:
    rl, redis = limiter
    # "After 2 failures, a block of 30 s that doubles with each further failure" (auth.md §8).
    backoff = Backoff(free_failures=2, base_seconds=30, cap_seconds=100)
    assert await rl.record_failure("s", "k", backoff) is None
    blocks: list[int | None] = []
    for _ in range(4):
        blocks.append(await rl.record_failure("s", "k", backoff))
        blocked = await rl.blocked_for("s", "k")
        assert blocked is not None and blocked <= 100
        await redis.delete(*(await redis.keys("*block*")))
    assert blocks == [30, 60, 100, 100]


async def test_clear_failures_and_hashed_keys(limiter: tuple[RateLimiter, Redis]) -> None:
    rl, redis = limiter
    backoff = Backoff(free_failures=1, base_seconds=30)
    assert await rl.record_failure("sign_in", "ada@example.com", backoff) == 30
    keys = [str(key) for key in await redis.keys("*")]
    assert keys and not any("ada" in key for key in keys)  # no addresses in Redis
    await rl.clear_failures("sign_in", "ada@example.com")
    assert await rl.blocked_for("sign_in", "ada@example.com") is None
    assert await redis.keys("*") == []
