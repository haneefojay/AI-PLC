"""``ladder.v1``: validate a ladder model and preview its Structured Text.

Contract: docs/specs/ladder-model.md. Nothing is stored and no container runs: both answers are
pure functions of the request.
"""

from __future__ import annotations

import hashlib
from typing import Any

from fastapi import APIRouter, Depends

from aiplc_core.kernel.errors import RateLimitedError, UnauthorizedError
from aiplc_core.kernel.http.deps import KernelDep
from aiplc_core.kernel.http.errors import ErrorResponse
from aiplc_core.kernel.ratelimit import Window
from aiplc_core.modules.identity import OptionalUserDep
from aiplc_core.modules.ladder.schemas import (
    LadderCompilation,
    LadderCompileRequest,
    LadderProblem,
    LadderValidateRequest,
    LadderValidation,
    RungLinesOut,
)
from aiplc_core.modules.ladder.service import compile_model
from aiplc_ladder import validate


async def enforce_access(user: OptionalUserDep, kernel: KernelDep) -> None:
    """A session is required; both operations share one limit per user."""
    if user is None:
        raise UnauthorizedError("Sign in to continue.")
    settings = kernel.settings
    window = Window(settings.ladder_rate_limit, settings.ladder_rate_window_seconds)
    retry_after = await kernel.limiter.hit("ladder_user", str(user.id), window)
    if retry_after is not None:
        raise RateLimitedError(
            "Too many ladder requests. Try again shortly.", retry_after_seconds=retry_after
        )


def _error(description: str) -> dict[str, Any]:
    return {"model": ErrorResponse, "description": description}


router = APIRouter(
    prefix="/v1/ladder",
    tags=["ladder"],
    dependencies=[Depends(enforce_access)],
    responses={
        401: _error("No session"),
        413: _error("The ladder is over 256 KiB or nested more than 40 levels"),
        429: _error("Too many ladder requests from this user; see Retry-After"),
    },
)


@router.post(
    "/validate",
    responses={422: _error("Not the shape of ladder.v1; `details` lists the problems")},
)
def validate_ladder(body: LadderValidateRequest) -> LadderValidation:
    """Check a ladder model and list its problems.

    Returns 200 whether or not the model is valid: the problems are the result.
    """
    io = None if body.io is None else [point.to_ladder() for point in body.io]
    problems = validate(body.ladder, io)
    return LadderValidation(
        valid=not problems,
        problems=[
            LadderProblem(code=p.code, message=p.message, rung=p.rung, path=p.path)
            for p in problems
        ],
    )


@router.post(
    "/compile",
    responses={422: _error("The ladder has problems; `details` lists them")},
)
def compile_ladder_model(body: LadderCompileRequest) -> LadderCompilation:
    """Compile a valid ladder model to Structured Text. The same model gives the same text."""
    compiled = compile_model(body.ladder)
    data = compiled.source.encode("utf-8")
    return LadderCompilation(
        source=compiled.source,
        sha256=hashlib.sha256(data).hexdigest(),
        size_bytes=len(data),
        source_map=[
            RungLinesOut(rung=r.rung, start_line=r.start_line, end_line=r.end_line)
            for r in compiled.source_map
        ],
    )
