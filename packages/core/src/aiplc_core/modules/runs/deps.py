"""Runs' request dependencies: the module's services."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Request

from aiplc_core.modules.runs.module import RunsModule


def get_runs(request: Request) -> RunsModule:
    runs: RunsModule = request.app.state.modules.runs
    return runs


RunsDep = Annotated[RunsModule, Depends(get_runs)]
