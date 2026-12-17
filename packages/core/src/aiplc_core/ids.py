"""UUID version 7 identifiers (RFC 9562 §5.7): time-ordered, so new rows sort last.

Python 3.14 adds ``uuid.uuid7``; until the project's minimum Python reaches it, this module
generates them. Within one process, ids are strictly increasing even within one millisecond:
the 12-bit ``rand_a`` field holds a counter seeded randomly each millisecond (RFC 9562 §6.2,
method 1), and the timestamp is advanced if the counter overflows.
"""

from __future__ import annotations

import secrets
import threading
import time
import uuid

_lock = threading.Lock()
_last_ms = 0
_counter = 0
_COUNTER_MAX = 0xFFF


def uuid7() -> uuid.UUID:
    """Return a new UUIDv7."""
    global _last_ms, _counter
    with _lock:
        now_ms = time.time_ns() // 1_000_000
        if now_ms > _last_ms:
            _last_ms = now_ms
            # Leave headroom so the counter rarely overflows within a millisecond.
            _counter = secrets.randbits(11)
        else:
            _counter += 1
            if _counter > _COUNTER_MAX:
                _last_ms += 1
                _counter = secrets.randbits(11)
        ms, counter = _last_ms, _counter
    rand_b = secrets.randbits(62)
    value = (ms & 0xFFFF_FFFF_FFFF) << 80
    value |= 0x7 << 76  # version
    value |= counter << 64
    value |= 0b10 << 62  # variant
    value |= rand_b
    return uuid.UUID(int=value)


def uuid7_timestamp_ms(value: uuid.UUID) -> int:
    """The Unix time in milliseconds embedded in a UUIDv7."""
    return value.int >> 80
