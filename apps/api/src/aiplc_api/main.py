"""FastAPI application factory and ASGI entry point.

Run locally from ``apps/api`` with: ``uv run fastapi dev``
"""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from aiplc_api import __version__
from aiplc_api.errors import ErrorNormalizationMiddleware, install_error_handlers
from aiplc_api.request_id import HEADER as REQUEST_ID_HEADER
from aiplc_api.request_id import RequestIdMiddleware
from aiplc_api.routes import health, plants, projects, toolchain
from aiplc_api.security import NoStoreMiddleware, OriginCheckMiddleware
from aiplc_api.services import build_services
from aiplc_core.kernel.app import build_kernel
from aiplc_core.kernel.config import Settings, get_settings
from aiplc_core.kernel.http.errors import ERROR_RESPONSES
from aiplc_core.kernel.jobs import TaskiqJobQueue
from aiplc_core.kernel.logging import configure_logging
from aiplc_core.modules import build_modules, identity, organizations
from aiplc_core.registry import register_jobs
from aiplc_plc.compiler import CompilerService
from aiplc_plc.sandbox import DockerContainerRunner
from aiplc_simulator.registry import PlantRegistry

# Requests carry prompts and programs, never large uploads. The limit is set on the top-level
# router rather than the app: FastAPI's app-level limiter runs outside user middleware, so its
# 413 would bypass the error envelope. Every route must be included through ``api_router``.
MAX_BODY_BYTES = 1_000_000


def build_api_router() -> APIRouter:
    router = APIRouter(max_body_size=MAX_BODY_BYTES)
    router.include_router(health.router)
    router.include_router(identity.router)
    router.include_router(organizations.me_router)
    router.include_router(organizations.router)
    router.include_router(projects.router)
    router.include_router(toolchain.router)
    router.include_router(plants.router)
    return router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
    kernel = app.state.kernel
    await kernel.startup()
    try:
        yield
    finally:
        await kernel.shutdown()


def create_app(settings: Settings | None = None, *, queue: TaskiqJobQueue | None = None) -> FastAPI:
    """Build the API application. ``queue`` replaces the Redis job queue (tests)."""
    settings = settings or get_settings()
    configure_logging(settings.log_level, json=settings.is_production)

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
    kernel = build_kernel(settings, queue=queue)
    if queue is None:
        register_jobs(kernel.queue)
    app.state.kernel = kernel
    app.state.modules = build_modules(kernel)
    app.state.services = build_services(kernel)
    app.state.compiler_service = CompilerService(
        DockerContainerRunner(settings.docker_binary),
        image=settings.compiler_image,
        timeout_seconds=settings.compile_timeout_seconds,
        test_timeout_seconds=settings.compile_test_timeout_seconds,
    )
    # Reference plants are trusted files: load and check them now, so a broken one fails start-up.
    app.state.plant_registry = PlantRegistry()
    app.state.plant_registry.plants()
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
    app.add_middleware(NoStoreMiddleware)
    # Added last so it is the outermost middleware and every response carries the id.
    app.add_middleware(RequestIdMiddleware)
    app.include_router(build_api_router())
    return app


app = create_app()
