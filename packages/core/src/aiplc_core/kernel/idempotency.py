"""Idempotency keys (docs/specs/api-conventions.md section 4).

A request that carries ``Idempotency-Key`` is executed once per (scope, user, key) for 24
hours. The record is written in the same transaction as the work, so the response is stored if
and only if the work committed:

1. ``claim`` removes an expired record for the key, then inserts a placeholder. A concurrent
   request with the same key waits on the unique index until the first one commits or rolls
   back. If the first committed, the stored response is returned instead; if it rolled back,
   the second request goes ahead.
2. The caller does the work, then ``complete`` stores the response status and body.
3. The caller commits.

The same key with a different request body is a ``409 conflict``. This is infrastructure only:
modules decide which endpoints take a key.
"""

from __future__ import annotations

import hashlib
import json
import re
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import Index, Integer, String, delete, func, select, update
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin, utcnow
from aiplc_core.kernel.errors import ConflictError

HEADER = "Idempotency-Key"
KEY_PATTERN = re.compile(r"[A-Za-z0-9._:\-]{8,128}")
TTL = timedelta(hours=24)
REUSED = "This idempotency key was already used with a different request."


class IdempotencyRecord(IdMixin, Base):
    __tablename__ = "idempotency_records"
    __table_args__ = (
        Index("uq_idempotency_records_key", "scope", "user_id", "key", unique=True),
        Index("ix_idempotency_records_expires_at", "expires_at"),
    )

    scope: Mapped[str] = mapped_column(String(64))
    user_id: Mapped[uuid.UUID]
    key: Mapped[str] = mapped_column(String(128))
    request_sha256: Mapped[str] = mapped_column(String(64))
    response_status: Mapped[int | None] = mapped_column(Integer)
    response_body: Mapped[Any] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    expires_at: Mapped[datetime]


@dataclass(frozen=True)
class StoredResponse:
    status: int
    body: Any


def request_hash(body: Any) -> str:
    """SHA-256 of the request body as canonical JSON (key order and spacing do not matter)."""
    text = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)
    return hashlib.sha256(text.encode()).hexdigest()


@dataclass(frozen=True)
class IdempotencyClaim:
    """A key claimed by this request; ``complete`` stores the response in the same transaction."""

    record_id: uuid.UUID

    async def complete(self, db: AsyncSession, status: int, body: Any) -> None:
        await db.execute(
            update(IdempotencyRecord)
            .where(IdempotencyRecord.id == self.record_id)
            .values(response_status=status, response_body=body)
        )


async def claim(
    db: AsyncSession, *, scope: str, user_id: uuid.UUID, key: str, request_sha256: str
) -> IdempotencyClaim | StoredResponse:
    """Claim ``key`` for this request, or return the response stored by an earlier one."""
    now = utcnow()
    await db.execute(
        delete(IdempotencyRecord)
        .where(IdempotencyRecord.scope == scope)
        .where(IdempotencyRecord.user_id == user_id)
        .where(IdempotencyRecord.key == key)
        .where(IdempotencyRecord.expires_at <= now)
    )
    record_id = uuid.uuid4()
    inserted = await db.scalar(
        insert(IdempotencyRecord)
        .values(
            id=record_id,
            scope=scope,
            user_id=user_id,
            key=key,
            request_sha256=request_sha256,
            expires_at=now + TTL,
        )
        .on_conflict_do_nothing(index_elements=["scope", "user_id", "key"])
        .returning(IdempotencyRecord.id)
    )
    if inserted is not None:
        return IdempotencyClaim(inserted)
    existing = await db.scalar(
        select(IdempotencyRecord)
        .where(IdempotencyRecord.scope == scope)
        .where(IdempotencyRecord.user_id == user_id)
        .where(IdempotencyRecord.key == key)
    )
    if existing is None or existing.response_status is None:
        # Committed records always hold a response; this is only reachable by a caller bug.
        raise ConflictError(REUSED)
    if existing.request_sha256 != request_sha256:
        raise ConflictError(REUSED)
    return StoredResponse(existing.response_status, existing.response_body)


async def delete_expired(db: AsyncSession) -> int:
    """Remove expired records (run periodically; returns how many were removed)."""
    result = await db.execute(
        delete(IdempotencyRecord).where(IdempotencyRecord.expires_at <= utcnow())
    )
    return int(result.rowcount or 0)  # pyright: ignore[reportAttributeAccessIssue, reportUnknownMemberType, reportUnknownArgumentType]
