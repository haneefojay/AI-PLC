"""The run workers: what Taskiq loads in each run-worker process (ADR-0016 §3, ADR-0020).

A run worker consumes one stream, one run at a time with nothing prefetched: ``aiplc_worker.runs``
the runs, ``aiplc_worker.long_runs`` the long ones on real process times. Only run workers need
the Docker socket. Each builds the kernel and the modules like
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
from typing import Literal

from aiplc_core.kernel.app import build_kernel
from aiplc_core.kernel.config import get_settings
from aiplc_core.kernel.logging import configure_logging, get_logger
from aiplc_core.kernel.telemetry import configure_errors
from aiplc_core.modules import build_modules, register_jobs, runs
from aiplc_worker import __version__

Lane = Literal["runs", "long-runs"]


class RunWorker:
    """One lane's worker, assembled at import so that Taskiq finds its broker."""

    def __init__(self, lane: Lane) -> None:
        self.settings = get_settings()
        configure_logging(self.settings.log_level, json=self.settings.is_production)
        configure_errors(self.settings)
        self.log = get_logger("aiplc.worker.runs")
        settings = self.settings
        self.kernel = build_kernel(settings)
        kernel = self.kernel
        register_jobs(kernel.queue, kernel.run_queue, kernel.long_run_queue, settings=settings)
        self.modules = build_modules(kernel)
        self.lane = lane
        self.queue = kernel.run_queue if lane == "runs" else kernel.long_run_queue
        self.sandboxes = runs.SandboxManager(
            runs.SandboxConfig(
                installation=runs.installation_id(settings.database_url),
                docker_binary=settings.docker_binary,
                driver_image=settings.sandbox_image,
                runtime_image=settings.plc_runtime_image,
                driver_memory_mb=settings.sandbox_driver_memory_mb,
                runtime_memory_mb=settings.sandbox_runtime_memory_mb,
                cpus=settings.sandbox_cpus,
                start_timeout_seconds=settings.container_timeout(30.0),
            )
        )
        self._executor: runs.RunExecutor | None = None
        self._maintenance: asyncio.Task[None] | None = None
        self.queue.on_worker_startup(self._startup)
        self.queue.on_worker_shutdown(self._shutdown)

    async def _maintain(self, executor: runs.RunExecutor, worker_id: str) -> None:
        sessions = self.kernel.session_factory
        service = self.modules.runs.runs
        timeout = timedelta(seconds=self.settings.run_heartbeat_timeout_seconds)
        while True:
            steps = {
                # Either worker re-enqueues for both lanes: each run goes to its own stream.
                "sweep": lambda: runs.maintenance.sweep_queued(
                    sessions, service, self.kernel.jobs.enqueue
                ),
                "expire": lambda: runs.maintenance.expire_lost(
                    sessions, self.kernel.redis, service, heartbeat_timeout=timeout
                ),
                "reap": lambda: runs.maintenance.reap_sandboxes(
                    sessions,
                    service,
                    self.sandboxes,
                    worker_id=worker_id,
                    current_run=executor.current_run,
                ),
                "idempotency": lambda: runs.maintenance.delete_expired_idempotency(sessions),
            }
            for name, step in steps.items():
                try:
                    await step()
                    if name in ("reap", "sweep"):
                        await self.kernel.redis.set(f"health:runs:{name}", worker_id, ex=150)
                except Exception as exc:  # a failing step never stops the others or the worker
                    self.log.warning("maintenance.failed", step=name, error=type(exc).__name__)
            await asyncio.sleep(runs.maintenance.INTERVAL_SECONDS)

    async def _warm_up_compiler(self) -> None:
        """Taskiq takes no run before startup ends. A failure here never stops the worker: Docker
        may be back by the first run, and a run that cannot compile says so itself."""
        try:
            duration_ms = await asyncio.to_thread(self.modules.toolchain.compiler.warm_up)
        except Exception as exc:
            self.log.warning("compiler.warm_up_failed", error=type(exc).__name__)
        else:
            self.log.info("compiler.warm", duration_ms=duration_ms)

    async def _startup(self) -> None:
        settings, kernel, modules = self.settings, self.kernel, self.modules
        if settings.run_idle_timeout_effective_seconds <= settings.run_time_limit_max_seconds:
            raise RuntimeError("the run stream's idle timeout must exceed the run time limit cap")
        await self._warm_up_compiler()
        worker_id = f"{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:8]}"
        executor = runs.RunExecutor(
            session_factory=kernel.session_factory,
            redis=kernel.redis,
            runs=modules.runs.runs,
            programs=modules.runs.programs,
            traces=modules.runs.traces,
            internals=modules.runs.internals,
            plants=modules.plants.registry,
            compile_program=modules.toolchain.compiler.compile_for_runtime,
            sandboxes=self.sandboxes,
            config=runs.ExecutorConfig(
                worker_id=worker_id,
                worker_version=__version__,
                runtime_image=settings.plc_runtime_image,
                sandbox_image=settings.sandbox_image,
                shutdown_grace_seconds=settings.run_shutdown_grace_seconds,
            ),
            sandbox_image_ref=lambda: self.sandboxes.image_reference(settings.sandbox_image),
        )
        self.queue.set_context(runs.RunJobContext(executor=executor))
        self._executor = executor
        self._maintenance = asyncio.create_task(self._maintain(executor, worker_id))
        self.log.info("run_worker.ready", worker_id=worker_id, lane=self.lane)

    async def _shutdown(self) -> None:
        if self._maintenance is not None:
            self._maintenance.cancel()
            with contextlib.suppress(BaseException):
                await self._maintenance
        if self._executor is not None:
            # Taskiq waited the grace period for the run; whatever still runs ends now.
            await self._executor.abort_current()
        await self.kernel.redis.aclose()
        await self.kernel.engine.dispose()
        self.log.info("run_worker.stopped", lane=self.lane)
