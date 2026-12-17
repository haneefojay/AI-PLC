"""Application settings, loaded from environment variables prefixed with ``AIPLC_``."""

from __future__ import annotations

from enum import StrEnum
from functools import lru_cache

from pydantic import Field, SecretStr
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

    @property
    def is_production(self) -> bool:
        return self.env is Environment.PRODUCTION


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings (cached after the first call)."""
    return Settings()
