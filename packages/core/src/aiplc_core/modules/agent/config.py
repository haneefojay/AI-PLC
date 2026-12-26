"""The model settings an agent run is created with and keeps (docs/specs/runs.md section 10a)."""

from __future__ import annotations

import uuid
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from aiplc_agent import engine
from aiplc_core.kernel.config import AIProvider, Environment, Settings
from aiplc_core.modules.runs import SCRIPTED_PROVIDER

#: Extra calls a run may spend on ladders that the validator refused (agent.v1).
MAX_LADDER_RETRIES = 3


class AgentConfig(BaseModel):
    """Never a key: that stays in the server's settings."""

    model_config = ConfigDict(frozen=True)

    provider: str
    model: str | None
    input_usd_per_million: Decimal
    output_usd_per_million: Decimal
    max_output_tokens: int
    timeout_seconds: float
    prompt_version: int = engine.PROMPT_VERSION
    round_cap: int = 5
    ladder_retries: int = MAX_LADDER_RETRIES
    #: A benchmark's own ceiling, on top of the monthly ones.
    spending_limit_usd_micros: int | None = None

    # A sweep shares a lifetime cap across its two separately accounted benchmark runs.
    sweep_peer: uuid.UUID | None = Field(default=None, exclude_if=lambda value: value is None)

    @property
    def scripted(self) -> bool:
        return self.provider == SCRIPTED_PROVIDER

    @property
    def ready(self) -> bool:
        """A model is chosen and, unless it is the scripted one, its prices are known."""
        priced = self.input_usd_per_million > 0 and self.output_usd_per_million > 0
        return bool(self.model) and (self.scripted or priced)


def scripted_allowed(settings: Settings) -> bool:
    return settings.ai_fake and settings.env != Environment.PRODUCTION


def generation(settings: Settings) -> AgentConfig:
    fake = scripted_allowed(settings)
    return AgentConfig(
        provider=SCRIPTED_PROVIDER if fake else settings.ai_provider.value,
        model="scripted" if fake else settings.ai_model,
        input_usd_per_million=settings.ai_input_usd_per_million,
        output_usd_per_million=settings.ai_output_usd_per_million,
        max_output_tokens=settings.ai_max_output_tokens,
        timeout_seconds=settings.ai_timeout_seconds,
        round_cap=settings.ai_round_cap,
    )


def conversation(settings: Settings) -> AgentConfig:
    """The specification conversation may use a cheaper model with its own prices."""
    config = generation(settings).model_copy(
        update={"max_output_tokens": settings.ai_spec_max_output_tokens}
    )
    # The scripted model stands in for either one, so here it costs the conversation's prices.
    model = config.model if config.scripted else settings.ai_spec_model
    if not model or model == settings.ai_model:
        return config
    return config.model_copy(
        update={
            "model": model,
            "input_usd_per_million": settings.ai_spec_input_usd_per_million,
            "output_usd_per_million": settings.ai_spec_output_usd_per_million,
        }
    )


def provider_key(settings: Settings, provider: str) -> str:
    key = (
        settings.openai_api_key
        if provider == AIProvider.OPENAI.value
        else settings.anthropic_api_key
    )
    return key.get_secret_value() if key else ""
