"""FastAPI application factory and ASGI entry point.

Run locally from ``apps/api`` with: ``uv run fastapi dev``
"""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from aiplc_api import __version__
from aiplc_api.routes import health
from aiplc_core.config import Settings, get_settings
from aiplc_core.logging import configure_logging


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the API application."""
    settings = settings or get_settings()
    configure_logging(settings.log_level, json=settings.is_production)

    app = FastAPI(
        title="AI PLC API",
        version=__version__,
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None,
        # Requests carry prompts and programs, never large uploads.
        max_body_size=1_000_000,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.api_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(health.router)
    return app


app = create_app()
