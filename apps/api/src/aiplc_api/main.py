"""FastAPI application factory and ASGI entry point.

Run locally from ``apps/api`` with: ``uv run fastapi dev``
"""

from __future__ import annotations

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from aiplc_api import __version__
from aiplc_api.errors import ERROR_RESPONSES, ErrorNormalizationMiddleware, install_error_handlers
from aiplc_api.request_id import HEADER as REQUEST_ID_HEADER
from aiplc_api.request_id import RequestIdMiddleware
from aiplc_api.routes import health
from aiplc_core.config import Settings, get_settings
from aiplc_core.logging import configure_logging

# Requests carry prompts and programs, never large uploads. The limit is set on the top-level
# router rather than the app: FastAPI's app-level limiter runs outside user middleware, so its
# 413 would bypass the error envelope. Every route must be included through ``api_router``.
MAX_BODY_BYTES = 1_000_000


def build_api_router() -> APIRouter:
    router = APIRouter(max_body_size=MAX_BODY_BYTES)
    router.include_router(health.router)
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
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.api_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=[REQUEST_ID_HEADER],
    )
    app.add_middleware(ErrorNormalizationMiddleware)
    # Added last so it is the outermost middleware and every response carries the id.
    app.add_middleware(RequestIdMiddleware)
    app.include_router(build_api_router())
    return app


app = create_app()
