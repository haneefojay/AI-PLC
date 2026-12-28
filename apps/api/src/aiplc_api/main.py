"""FastAPI application factory and ASGI entry point.

Run locally from ``apps/api`` with: ``uv run fastapi dev``
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager, suppress

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from aiplc_api import __version__
from aiplc_api.errors import ErrorNormalizationMiddleware, install_error_handlers
from aiplc_api.metrics import LocalMetrics, MeasureHTTP
from aiplc_api.request_id import HEADER as REQUEST_ID_HEADER
from aiplc_api.request_id import RequestIdMiddleware
from aiplc_api.routes import health
from aiplc_api.security import OriginCheckMiddleware, ResponseHeadersMiddleware
from aiplc_core.kernel.app import build_kernel
from aiplc_core.kernel.config import Settings, get_settings
from aiplc_core.kernel.http.errors import ERROR_RESPONSES
from aiplc_core.kernel.jobs import TaskiqJobQueue
from aiplc_core.kernel.logging import configure_logging
from aiplc_core.kernel.telemetry import configure_errors
from aiplc_core.modules import (
    admin,
    agent,
    build_modules,
    deployments,
    evaluation,
    exports,
    identity,
    ladder,
    organizations,
    plants,
    projects,
    register_jobs,
    runs,
    toolchain,
)

# Requests carry prompts and programs, never large uploads. The limit is set on the top-level
# router rather than the app: FastAPI's app-level limiter runs outside user middleware, so its
# 413 would bypass the error envelope. Every route must be included through ``api_router``.
MAX_BODY_BYTES = 1_000_000


def build_api_router() -> APIRouter:
    router = APIRouter(max_body_size=MAX_BODY_BYTES)
    router.include_router(health.router)
    router.include_router(identity.router)
    router.include_router(identity.data_api.router, tags=["me"])
    router.include_router(admin.router)
    router.include_router(organizations.me_router)
    router.include_router(organizations.router)
    router.include_router(projects.router)
    router.include_router(toolchain.router)
    router.include_router(ladder.router)
    router.include_router(plants.router)
    router.include_router(runs.programs_router)
    router.include_router(runs.router)
    router.include_router(exports.router)
    router.include_router(agent.router)
    router.include_router(evaluation.router)
    router.include_router(runs.usage_router)
    router.include_router(deployments.router)
    router.include_router(runs.events_router)
    return router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
    kernel = app.state.kernel
    if kernel.settings.is_production:
        identity.require_release_policies()
    await kernel.startup()
    monitor = None
    if kernel.settings.metrics_directory is not None:
        monitor = asyncio.create_task(
            app.state.metrics.monitor(kernel, kernel.settings.metrics_directory)
        )
    try:
        yield
    finally:
        if monitor:
            monitor.cancel()
            with suppress(asyncio.CancelledError):
                await monitor
        await kernel.shutdown()


def create_app(
    settings: Settings | None = None,
    *,
    queue: TaskiqJobQueue | None = None,
    run_queue: TaskiqJobQueue | None = None,
) -> FastAPI:
    """Build the API application. ``queue`` and ``run_queue`` replace the Redis queues (tests;
    without ``run_queue``, runs go to ``queue``)."""
    settings = settings or get_settings()
    configure_logging(settings.log_level, json=settings.is_production)
    configure_errors(settings)

    app = FastAPI(
        lifespan=lifespan,
        title="Zoralogic API",
        version=__version__,
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None,
        responses=ERROR_RESPONSES,
    )
    install_error_handlers(app)
    app.state.settings = settings
    # Connections open lazily, so building the kernel needs neither Postgres nor Redis.
    kernel = build_kernel(settings, queue=queue, run_queue=run_queue)
    if queue is None:
        register_jobs(kernel.queue, kernel.run_queue, kernel.long_run_queue, settings=settings)
    app.state.kernel = kernel
    app.state.modules = build_modules(kernel)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.api_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        # Retry-After is not CORS-safelisted; the editor needs it for the compile-limit countdown.
        expose_headers=[REQUEST_ID_HEADER, "Retry-After"],
    )
    # Cookie sessions: every state-changing request must come from a trusted origin (CSRF).
    app.add_middleware(OriginCheckMiddleware, trusted_origins=settings.trusted_origins)
    app.add_middleware(ErrorNormalizationMiddleware)
    app.add_middleware(ResponseHeadersMiddleware)
    # Added last so it is the outermost middleware and every response carries the id.
    app.add_middleware(RequestIdMiddleware)
    if settings.metrics_directory is not None:
        app.state.metrics = LocalMetrics()
        app.add_middleware(MeasureHTTP, metrics=app.state.metrics)
    app.include_router(build_api_router())
    return app


app = create_app()
