"""The run engine owns execution and verdicts. Agent supplies candidates and ranks attempts."""

from __future__ import annotations

import uuid
from typing import Any, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_simulator.loader import Plant

from .models import Run


class AgentStopError(Exception):
    """Safe failure category for an interrupted model call."""


class AgentHooks(Protocol):
    async def prepare(
        self, db: AsyncSession, org: uuid.UUID, spec_id: uuid.UUID, plant_id: str | None
    ) -> tuple[uuid.UUID, Plant]: ...
    async def generate(
        self, run: Run, number: int, feedback: dict[str, Any]
    ) -> tuple[str, str]: ...
    async def record(
        self, db: AsyncSession, run: Run, number: int, program: uuid.UUID, explanation: str
    ) -> None: ...
    async def evaluate(
        self, db: AsyncSession, run: Run, number: int, result: dict[str, Any]
    ) -> int | None: ...
