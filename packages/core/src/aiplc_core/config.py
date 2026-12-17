"""Application settings, loaded from environment variables prefixed with ``AIPLC_``."""

from __future__ import annotations

from enum import StrEnum
from functools import lru_cache
from pathlib import Path
from typing import Self

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Environment(StrEnum):
    DEVELOPMENT = "development"
    TEST = "test"
    PRODUCTION = "production"


class AIProvider(StrEnum):
    ANTHROPIC = "anthropic"
    OPENAI = "openai"


class Settings(BaseSettings):
    """Runtime configuration shared by the API and the worker."""

    model_config = SettingsConfigDict(
        env_prefix="AIPLC_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    env: Environment = Environment.DEVELOPMENT
    log_level: str = "INFO"

    # Credentials come from the environment (.env); the default has none.
    database_url: str = "postgresql+psycopg://localhost:5432/aiplc"
    redis_url: str = "redis://localhost:6379/0"

    api_cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])

    ai_provider: AIProvider = AIProvider.ANTHROPIC
    ai_model: str | None = None
    ai_monthly_budget_usd: float = Field(default=10.0, ge=0)

    # Provider keys use the providers' conventional variable names (no prefix).
    anthropic_api_key: SecretStr | None = Field(default=None, validation_alias="ANTHROPIC_API_KEY")
    openai_api_key: SecretStr | None = Field(default=None, validation_alias="OPENAI_API_KEY")

    # --- PLC toolchain (B1; docs/specs/toolchain.md) ------------------------------------
    # Images are pinned in aiplc_plc.pins; these settings only override them.
    compiler_image: str = "aiplc/strucpp:1.0.0"
    compile_timeout_seconds: float = Field(default=10.0, gt=0, le=60)
    compile_test_timeout_seconds: float = Field(default=60.0, gt=0, le=600)
    compile_rate_limit: int = Field(default=30, ge=1)
    compile_rate_window_seconds: int = Field(default=60, ge=1)
    docker_binary: str = "docker"

    plc_runtime_url: str = "https://localhost:8443"
    plc_runtime_image: str = (
        "ghcr.io/autonomy-logic/openplc-runtime:v4.4.1"
        "@sha256:01190a7eb7409c4ac874d9cc91b469c85c7de94f2fa53aadf3ba403111849095"
    )
    plc_runtime_username: str = "aiplc"
    plc_runtime_password: SecretStr | None = None
    # CA bundle that signs the runtime's certificate (scripts/plc-dev-certs.sh). Verification
    # can only be turned off explicitly, and never in production.
    plc_runtime_ca_file: Path | None = None
    plc_runtime_tls_verify: bool = True

    @field_validator("plc_runtime_password", "plc_runtime_ca_file", mode="before")
    @classmethod
    def _blank_is_unset(cls, value: object) -> object:
        # `.env.example` lists these keys with empty values; an empty value means "not set".
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @model_validator(mode="after")
    def _runtime_tls_on_in_production(self) -> Self:
        if self.env is Environment.PRODUCTION and not self.plc_runtime_tls_verify:
            raise ValueError("AIPLC_PLC_RUNTIME_TLS_VERIFY cannot be false in production")
        return self

    @property
    def is_production(self) -> bool:
        return self.env is Environment.PRODUCTION


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings (cached after the first call)."""
    return Settings()
