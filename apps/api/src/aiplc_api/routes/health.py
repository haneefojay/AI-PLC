"""Liveness (``/health``) and readiness (``/ready``) endpoints."""

from __future__ import annotations

import asyncio
from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from aiplc_api import __version__
from aiplc_api.deps import ServicesDep
from aiplc_api.errors import ErrorResponse
from aiplc_api.services import Services
from aiplc_core.errors import ServiceUnavailableError
from aiplc_core.logging import get_logger

log = get_logger("aiplc.api.health")

CHECK_TIMEOUT_SECONDS = 2.0

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    status: Literal["ok"]
    version: str


@router.get("/health")
async def health() -> HealthResponse:
    """Report that the process is up. Dependency checks belong in a readiness probe."""
    return HealthResponse(status="ok", version=__version__)


class ReadyResponse(BaseModel):
    status: Literal["ready"]
    checks: dict[str, Literal["ok"]]


async def _database(services: Services) -> None:
    async with services.engine.connect() as connection:
        await connection.execute(text("SELECT 1"))


async def _redis(services: Services) -> None:
    await services.redis.ping()  # pyright: ignore[reportUnknownMemberType]


@router.get(
    "/ready",
    responses={503: {"model": ErrorResponse, "description": "A dependency is not reachable"}},
)
async def ready(services: ServicesDep) -> ReadyResponse:
    """Report whether Postgres and Redis answer. ``503`` lists the failing checks in ``details``."""
    failing: list[dict[str, Any]] = []
    for name, check in (("database", _database), ("redis", _redis)):
        try:
            await asyncio.wait_for(check(services), CHECK_TIMEOUT_SECONDS)
        except Exception as exc:  # any failure means not ready; the reason is logged, not returned
            log.warning("ready.check_failed", check=name, error=type(exc).__name__)
            failing.append({"check": name, "status": "unavailable"})
    if failing:
        raise ServiceUnavailableError("The service is not ready.", details=failing)
    return ReadyResponse(status="ready", checks={"database": "ok", "redis": "ok"})
