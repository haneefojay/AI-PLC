"""Cursor pagination (docs/specs/api-conventions.md §6): newest first by UUIDv7 id."""

from __future__ import annotations

import base64
import binascii
import uuid
from collections.abc import Callable
from dataclasses import dataclass

from aiplc_core.kernel.errors import ValidationFailedError

DEFAULT_LIMIT = 20
MAX_LIMIT = 100


@dataclass(frozen=True)
class Page[T]:
    items: list[T]
    next_cursor: str | None


def encode_cursor(last_id: uuid.UUID) -> str:
    return base64.urlsafe_b64encode(last_id.bytes).decode("ascii").rstrip("=")


def decode_cursor(cursor: str | None) -> uuid.UUID | None:
    if cursor is None:
        return None
    try:
        raw = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4))
        return uuid.UUID(bytes=raw)
    except (binascii.Error, ValueError) as exc:
        raise ValidationFailedError(
            "The cursor is invalid.",
            details=[
                {"location": ["query", "cursor"], "message": "Invalid cursor", "type": "cursor"}
            ],
        ) from exc


def page_of[T](rows: list[T], limit: int, identifier: Callable[[T], uuid.UUID]) -> Page[T]:
    """Format the limit+1 rows of a keyset query."""
    return Page(
        rows[:limit], encode_cursor(identifier(rows[limit - 1])) if len(rows) > limit else None
    )
