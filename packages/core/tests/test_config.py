from pathlib import Path

import pytest

from aiplc_core.config import AIProvider, Environment, Settings


def test_defaults_are_safe_for_local_development(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AIPLC_ENV", raising=False)
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.env is Environment.DEVELOPMENT
    assert not settings.is_production
    assert settings.ai_provider is AIProvider.ANTHROPIC


def test_provider_is_switchable_by_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AIPLC_AI_PROVIDER", "openai")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.ai_provider is AIProvider.OPENAI
    assert settings.openai_api_key is not None
    assert settings.openai_api_key.get_secret_value() == "sk-test"


def test_negative_budget_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AIPLC_AI_MONTHLY_BUDGET_USD", "-1")
    with pytest.raises(ValueError, match="greater than or equal"):
        Settings(_env_file=None)  # type: ignore[call-arg]


def test_env_example_loads(monkeypatch: pytest.MonkeyPatch) -> None:
    """Every value in `.env.example` must parse, so a fresh copy of it works as `.env`."""
    for name in ("AIPLC_ENV", "AIPLC_API_CORS_ORIGINS", "AIPLC_PLC_RUNTIME_PASSWORD"):
        monkeypatch.delenv(name, raising=False)
    example = Path(__file__).resolve().parents[3] / ".env.example"
    settings = Settings(_env_file=example)  # type: ignore[call-arg]
    assert settings.api_cors_origins == ["http://localhost:3000"]
    assert settings.plc_runtime_password is None


def test_blank_runtime_password_is_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AIPLC_PLC_RUNTIME_PASSWORD", "")
    assert Settings(_env_file=None).plc_runtime_password is None  # type: ignore[call-arg]


def test_runtime_tls_cannot_be_disabled_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AIPLC_ENV", "production")
    monkeypatch.setenv("AIPLC_PLC_RUNTIME_TLS_VERIFY", "false")
    with pytest.raises(ValueError, match="TLS_VERIFY"):
        Settings(_env_file=None)  # type: ignore[call-arg]
