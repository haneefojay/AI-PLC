"""Rate limits held in Redis, shared by every API process (docs/specs/auth.md §9).

Two kinds:

- **Sliding window:** at most ``limit`` hits per ``window_seconds`` for a key.
- **Progressive backoff** for failures (sign-in, MFA, re-authentication): after
  ``free_failures`` failures within ``window_seconds``, every further failure blocks the key for
  ``base_seconds`` doubling each time, capped at ``cap_seconds``. Blocks always expire, so no
  account is ever locked permanently; a success clears the count.

Keys that identify a person (email addresses) are hashed before they reach Redis.
"""

from __future__ import annotations

import hashlib
import math
import time
from dataclasses import dataclass
from typing import Any, cast

from redis.asyncio import Redis

from aiplc_core.kernel.ids import uuid7

_SLIDING_WINDOW = """
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
if redis.call('ZCARD', key) >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  return math.max(1, tonumber(oldest[2]) + window - now)
end
redis.call('ZADD', key, now, ARGV[4])
redis.call('PEXPIRE', key, window)
return 0
"""

_RECORD_FAILURE = """
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1])) end
local free = tonumber(ARGV[2])
if n >= free then
  local delay = math.min(tonumber(ARGV[3]) * 2 ^ (n - free), tonumber(ARGV[4]))
  delay = math.floor(delay)
  redis.call('SET', KEYS[2], '1', 'EX', delay)
  return delay
end
return 0
"""


@dataclass(frozen=True)
class Window:
    limit: int
    seconds: int


@dataclass(frozen=True)
class Backoff:
    """After ``free_failures`` failures in ``window_seconds``, a block of ``base_seconds`` that
    doubles with each further failure, capped at ``cap_seconds`` (auth.md §8)."""

    free_failures: int = 5
    base_seconds: int = 30
    cap_seconds: int = 15 * 60
    window_seconds: int = 24 * 3600


def _key_part(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:32]


class RateLimiter:
    def __init__(self, redis: Redis, *, prefix: str = "aiplc:rl") -> None:
        self._redis = redis
        self._prefix = prefix
        self._sliding: Any = redis.register_script(_SLIDING_WINDOW)  # pyright: ignore[reportUnknownMemberType]
        self._failure: Any = redis.register_script(_RECORD_FAILURE)  # pyright: ignore[reportUnknownMemberType]

    def _key(self, kind: str, scope: str, key: str) -> str:
        return f"{self._prefix}:{kind}:{scope}:{_key_part(key)}"

    async def hit(self, scope: str, key: str, window: Window) -> int | None:
        """Record a hit. ``None`` if allowed, else the seconds until a slot frees."""
        now_ms = time.time_ns() // 1_000_000
        retry_ms = cast(
            int,
            await self._sliding(
                keys=[self._key("win", scope, key)],
                args=[now_ms, window.seconds * 1000, window.limit, str(uuid7())],
            ),
        )
        return None if int(retry_ms) == 0 else max(1, math.ceil(int(retry_ms) / 1000))

    async def blocked_for(self, scope: str, key: str) -> int | None:
        """Seconds left in a backoff block, or ``None`` when the key is not blocked."""
        ttl = int(await self._redis.ttl(self._key("block", scope, key)))
        return ttl if ttl > 0 else None

    async def record_failure(self, scope: str, key: str, backoff: Backoff) -> int | None:
        """Count a failure; returns the new block in seconds, if one started."""
        delay = cast(
            int,
            await self._failure(
                keys=[self._key("fail", scope, key), self._key("block", scope, key)],
                args=[
                    backoff.window_seconds,
                    backoff.free_failures,
                    backoff.base_seconds,
                    backoff.cap_seconds,
                ],
            ),
        )
        return int(delay) or None

    async def clear_failures(self, scope: str, key: str) -> None:
        await self._redis.delete(self._key("fail", scope, key), self._key("block", scope, key))
