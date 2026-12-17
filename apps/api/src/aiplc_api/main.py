"""FastAPI application factory and ASGI entry point.

Run locally from ``apps/api`` with: ``uv run fastapi dev``
"""

from __future__ import annotations

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from aiplc_api import __version__
from aiplc_api.errors import ERROR_RESPONSES, ErrorNormalizationMiddleware, install_error_handlers
from aiplc_api.rate_limit import SlidingWindowRateLimiter
from aiplc_api.request_id import HEADER as REQUEST_ID_HEADER
from aiplc_api.request_id import RequestIdMiddleware
from aiplc_api.routes import health, plants, toolchain
from aiplc_core.config import Settings, get_settings
from aiplc_core.logging import configure_logging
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
    router.include_router(toolchain.router)
    router.include_router(plants.router)
    return router


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the API application."""
    settings = settings or get_settings()
    configure_logging(settings.log_level, json=settings.is_production)

    app = FastAPI(
        title="Zoralogic API",
        version=__version__,
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None,
        responses=ERROR_RESPONSES,
    )
    install_error_handlers(app)
    app.state.settings = settings
    app.state.compiler_service = CompilerService(
        DockerContainerRunner(settings.docker_binary),
        image=settings.compiler_image,
        timeout_seconds=settings.compile_timeout_seconds,
        test_timeout_seconds=settings.compile_test_timeout_seconds,
    )
    # Reference plants are trusted files: load and check them now, so a broken one fails start-up.
    app.state.plant_registry = PlantRegistry()
    app.state.plant_registry.plants()
    app.state.compile_rate_limiter = SlidingWindowRateLimiter(
        settings.compile_rate_limit, settings.compile_rate_window_seconds
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.api_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        # Retry-After is not CORS-safelisted; the editor needs it for the compile-limit countdown.
        expose_headers=[REQUEST_ID_HEADER, "Retry-After"],
    )
    app.add_middleware(ErrorNormalizationMiddleware)
    # Added last so it is the outermost middleware and every response carries the id.
    app.add_middleware(RequestIdMiddleware)
    app.include_router(build_api_router())
    return app


app = create_app()
