"""Liveness endpoint used by Docker health checks and the web app."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from aiplc_api import __version__

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    status: Literal["ok"]
    version: str


@router.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    """Report that the process is up. Dependency checks belong in a readiness probe."""
    return HealthResponse(status="ok", version=__version__)
