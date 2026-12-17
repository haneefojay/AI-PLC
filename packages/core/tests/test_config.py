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
