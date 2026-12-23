"""The run engine owns execution and verdicts. Agent supplies candidates and ranks attempts."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Any, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_ladder import LadderModel
from aiplc_simulator.loader import Plant

from .models import Run


class AgentStopError(Exception):
    """Safe failure category for an interrupted model call, and how often the model was asked."""

    def __init__(self, category: str, attempts: int = 0) -> None:
        super().__init__(category)
        self.attempts = attempts


@dataclass(frozen=True)
class AgentProgram:
    """A program the agent wrote: always a valid ladder, never ST (ADR-0005)."""

    ladder: LadderModel
    explanation: str


class AgentHooks(Protocol):
    def pins(self) -> dict[str, Any]: ...
    async def prepare(
        self, db: AsyncSession, org: uuid.UUID, spec_id: uuid.UUID, plant_id: str | None
    ) -> tuple[uuid.UUID, Plant]: ...
    async def generate(self, run: Run, number: int, feedback: dict[str, Any]) -> AgentProgram: ...
    async def record(
        self, db: AsyncSession, run: Run, number: int, program: uuid.UUID, explanation: str
    ) -> None: ...
    async def evaluate(
        self, db: AsyncSession, run: Run, number: int, result: dict[str, Any]
    ) -> int | None: ...
