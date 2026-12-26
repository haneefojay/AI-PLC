"""The run worker's startup: the compiler is warm before the worker takes a run."""

from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import AsyncMock, Mock

import pytest

from aiplc_core.modules.runs import maintenance
from aiplc_plc.errors import CompilerUnavailableError
from aiplc_worker.run_worker import RunWorker


async def _start(monkeypatch: pytest.MonkeyPatch, warm_up: Any) -> list[str]:
    """Run the startup hook without a database; returns what happened, in order."""
    events: list[str] = []

    async def no_maintenance(*_: object) -> None:
        return None

    def compiler() -> int:
        events.append("warm_up")
        return warm_up()

    def ready(_context: object) -> None:
        events.append("ready")

    worker = RunWorker("runs")
    monkeypatch.setattr(worker, "_maintain", no_maintenance)
    monkeypatch.setattr(worker.modules.toolchain.compiler, "warm_up", compiler)
    monkeypatch.setattr(worker.queue, "set_context", ready)
    await worker._startup()  # pyright: ignore[reportPrivateUsage]
    await asyncio.sleep(0)
    return events


async def test_the_compiler_is_warmed_up_before_the_worker_is_ready(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert await _start(monkeypatch, lambda: 1200) == ["warm_up", "ready"]


async def test_a_failed_warm_up_does_not_stop_the_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail() -> int:
        raise CompilerUnavailableError("The compiler is unavailable.")

    assert await _start(monkeypatch, fail) == ["warm_up", "ready"]


def test_each_lane_has_its_own_stream_and_job() -> None:
    normal, long = RunWorker("runs"), RunWorker("long-runs")
    assert normal.queue.broker.find_task("runs.execute") is not None
    assert normal.queue.broker.find_task("runs.execute_long") is None
    assert long.queue.broker.find_task("runs.execute_long") is not None
    assert long.queue.broker.find_task("runs.execute") is None


async def test_cancelled_sweep_does_not_create_later_coroutines(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sweep = AsyncMock(side_effect=asyncio.CancelledError)
    later = AsyncMock()
    monkeypatch.setattr(maintenance, "sweep_queued", sweep)
    for step in ("expire_lost", "reap_sandboxes", "delete_expired_idempotency"):
        monkeypatch.setattr(maintenance, step, later)

    with pytest.raises(asyncio.CancelledError):
        await RunWorker("runs")._maintain(Mock(), "test-worker")  # pyright: ignore[reportPrivateUsage]
    sweep.assert_awaited_once()
    later.assert_not_called()


def test_container_timeout_only_extends_development_deadlines() -> None:
    from aiplc_core.kernel.config import Environment, Settings

    local = Settings(dev_container_timeout_seconds=600)
    assert local.model_copy(update={"env": Environment.DEVELOPMENT}).container_timeout(30) == 600
    assert local.model_copy(update={"env": Environment.PRODUCTION}).container_timeout(30) == 30
