"""The run worker's queue: the broker Taskiq loads in each run-worker process (ADR-0016 §3).

It consumes only the run stream (``aiplc:runs``), one run at a time with nothing prefetched,
and is the only process that needs the Docker socket. It builds the kernel and the modules like
the API, then a ``RunExecutor`` with the sandbox manager and the compiler. Before it takes a run
it compiles a small program once, so the first run does not meet a cold compiler. Every minute it
runs the maintenance steps (re-enqueue stuck runs, expire lost ones, reap sandboxes). On shutdown
it waits for the current run for the grace period, then ends it ``error`` and tears down its
sandbox.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import socket
import uuid
from datetime import timedelta

from aiplc_core.kernel.app import build_kernel
from aiplc_core.kernel.config import get_settings
from aiplc_core.kernel.logging import configure_logging, get_logger
from aiplc_core.modules import build_modules, register_jobs, runs
from aiplc_worker import __version__

settings = get_settings()
configure_logging(settings.log_level, json=settings.is_production)
log = get_logger("aiplc.worker.runs")

kernel = build_kernel(settings)
register_jobs(kernel.queue, kernel.run_queue, settings=settings)
modules = build_modules(kernel)
queue = kernel.run_queue
broker = queue.broker

sandboxes = runs.SandboxManager(
    runs.SandboxConfig(
        docker_binary=settings.docker_binary,
        driver_image=settings.sandbox_image,
        runtime_image=settings.plc_runtime_image,
        driver_memory_mb=settings.sandbox_driver_memory_mb,
        runtime_memory_mb=settings.sandbox_runtime_memory_mb,
        cpus=settings.sandbox_cpus,
    )
)
_state: dict[str, object] = {}


def _worker_id() -> str:
    return f"{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:8]}"


async def _maintenance(executor: runs.RunExecutor, worker_id: str) -> None:
    sessions = kernel.session_factory
    module = modules.runs
    # Create each coroutine only when it is about to be awaited. Shutdown can cancel any step.
    steps = {
        "sweep": lambda: runs.maintenance.sweep_queued(
            sessions, module.runs, kernel.run_queue.enqueue
        ),
        "expire": lambda: runs.maintenance.expire_lost(
            sessions,
            kernel.redis,
            module.runs,
            heartbeat_timeout=timedelta(seconds=settings.run_heartbeat_timeout_seconds),
        ),
        "reap": lambda: runs.maintenance.reap_sandboxes(
            sessions,
            module.runs,
            sandboxes,
            worker_id=worker_id,
            current_run=executor.current_run,
        ),
        "idempotency": lambda: runs.maintenance.delete_expired_idempotency(sessions),
    }
    while True:
        for name, step in steps.items():
            try:
                await step()
            except Exception as exc:  # one failing step never stops the others or the worker
                log.warning("maintenance.failed", step=name, error=type(exc).__name__)
        await asyncio.sleep(runs.maintenance.INTERVAL_SECONDS)


async def _warm_up_compiler() -> None:
    """Taskiq takes no run before startup ends. A failure here never stops the worker: Docker may
    be back by the first run, and a run that cannot compile says so itself."""
    try:
        duration_ms = await asyncio.to_thread(modules.toolchain.compiler.warm_up)
    except Exception as exc:
        log.warning("compiler.warm_up_failed", error=type(exc).__name__)
    else:
        log.info("compiler.warm", duration_ms=duration_ms)


async def _startup() -> None:
    if settings.run_idle_timeout_effective_seconds <= settings.run_time_limit_max_seconds:
        raise RuntimeError("the run stream's idle timeout must exceed the run time limit cap")
    await _warm_up_compiler()
    worker_id = _worker_id()
    executor = runs.RunExecutor(
        session_factory=kernel.session_factory,
        redis=kernel.redis,
        runs=modules.runs.runs,
        programs=modules.runs.programs,
        traces=modules.runs.traces,
        internals=modules.runs.internals,
        plants=modules.plants.registry,
        compile_program=modules.toolchain.compiler.compile_for_runtime,
        sandboxes=sandboxes,
        config=runs.ExecutorConfig(
            worker_id=worker_id,
            worker_version=__version__,
            runtime_image=settings.plc_runtime_image,
            sandbox_image=settings.sandbox_image,
            shutdown_grace_seconds=settings.run_shutdown_grace_seconds,
        ),
        sandbox_image_ref=lambda: sandboxes.image_reference(settings.sandbox_image),
    )
    queue.set_context(runs.RunJobContext(executor=executor))
    _state["executor"] = executor
    _state["maintenance"] = asyncio.create_task(_maintenance(executor, worker_id))
    log.info(
        "run_worker.ready",
        worker_id=worker_id,
        idle_timeout_seconds=settings.run_idle_timeout_effective_seconds,
        time_limit_cap_seconds=settings.run_time_limit_max_seconds,
    )


async def _shutdown() -> None:
    task = _state.get("maintenance")
    if isinstance(task, asyncio.Task):
        task.cancel()
        with contextlib.suppress(BaseException):
            await task
    executor = _state.get("executor")
    if isinstance(executor, runs.RunExecutor):
        # Taskiq waited the grace period for the run; whatever still runs ends now.
        await executor.abort_current()
    await kernel.redis.aclose()
    await kernel.engine.dispose()
    log.info("run_worker.stopped")


queue.on_worker_startup(_startup)
queue.on_worker_shutdown(_shutdown)
