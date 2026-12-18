"""Stored run traces (ADR-0016 section 2): gzip in Postgres, checked on every read.

The hash is the SHA-256 of the trace's canonical JSON (``aiplc_simulator.trace.canonical_json``)
before compression. ``load`` recomputes it and refuses a mismatch: a trace that does not match
its hash is never served. Lists and reports never load trace bytes (the column is deferred).
"""

from __future__ import annotations

import gzip
import hashlib
import uuid
from dataclasses import dataclass

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from aiplc_core.kernel.errors import AppError, NotFoundError
from aiplc_core.kernel.logging import get_logger
from aiplc_core.modules.runs.models import RunTrace

log = get_logger("aiplc.runs.traces")

NOT_FOUND = "No stored trace for this scenario."


class TraceIntegrityError(AppError):
    """A stored trace does not match its hash (500; never served)."""


@dataclass(frozen=True)
class StoredTrace:
    sha256: str
    text: str


@dataclass(frozen=True)
class StoredTraceGzip:
    sha256: str
    gzip_bytes: bytes


class TraceStore:
    def save(
        self,
        db: AsyncSession,
        *,
        run_id: uuid.UUID,
        organization_id: uuid.UUID,
        scenario_id: str,
        canonical_text: str,
    ) -> str:
        """Add a trace to the caller's transaction; returns its hash."""
        raw = canonical_text.encode("utf-8")
        sha = hashlib.sha256(raw).hexdigest()
        # mtime=0: the same trace always compresses to the same bytes.
        data = gzip.compress(raw, compresslevel=6, mtime=0)
        db.add(
            RunTrace(
                run_id=run_id,
                scenario_id=scenario_id,
                organization_id=organization_id,
                sha256=sha,
                size_bytes=len(raw),
                compressed_bytes=len(data),
                data=data,
            )
        )
        return sha

    async def _row(self, db: AsyncSession, run_id: uuid.UUID, scenario_id: str) -> RunTrace:
        row = await db.scalar(
            select(RunTrace)
            .options(undefer(RunTrace.data))
            .where(RunTrace.run_id == run_id)
            .where(RunTrace.scenario_id == scenario_id)
        )
        if row is None:
            raise NotFoundError(NOT_FOUND)
        return row

    def _check(self, row: RunTrace) -> bytes:
        try:
            raw = gzip.decompress(row.data)
        except (OSError, EOFError) as exc:
            log.error("run_trace.corrupt", run_id=str(row.run_id), scenario=row.scenario_id)
            raise TraceIntegrityError() from exc
        if hashlib.sha256(raw).hexdigest() != row.sha256 or len(raw) != row.size_bytes:
            log.error("run_trace.hash_mismatch", run_id=str(row.run_id), scenario=row.scenario_id)
            raise TraceIntegrityError()
        return raw

    async def load(self, db: AsyncSession, run_id: uuid.UUID, scenario_id: str) -> StoredTrace:
        row = await self._row(db, run_id, scenario_id)
        return StoredTrace(row.sha256, self._check(row).decode("utf-8"))

    async def load_gzip(
        self, db: AsyncSession, run_id: uuid.UUID, scenario_id: str
    ) -> StoredTraceGzip:
        """The stored compressed bytes, after checking that they decompress to the hash."""
        row = await self._row(db, run_id, scenario_id)
        self._check(row)
        return StoredTraceGzip(row.sha256, row.data)

    async def delete(self, db: AsyncSession, run_id: uuid.UUID, scenario_id: str) -> None:
        await db.execute(
            delete(RunTrace)
            .where(RunTrace.run_id == run_id)
            .where(RunTrace.scenario_id == scenario_id)
        )
