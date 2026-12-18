from pathlib import Path

import pytest

from aiplc_core.kernel.config import AIProvider, Environment, Settings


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


# --- accounts and sessions (B3) ----------------------------------------------------------


def production(**values: object) -> Settings:
    from aiplc_core.kernel.crypto import new_secrets_key

    base: dict[str, object] = {"env": "production", "secrets_key": new_secrets_key()}
    base.update(values)
    return Settings(_env_file=None, **base)  # type: ignore[call-arg]


def test_a_complete_production_configuration_loads() -> None:
    settings = production()
    assert settings.session_cookie_name == "__Host-zl_session"
    assert settings.mfa_cookie_name.startswith("__Host-")
    assert settings.session_cookie_secure is True


@pytest.mark.parametrize(
    ("values", "match"),
    [
        ({"toolchain_allow_anonymous": True}, "TOOLCHAIN_ALLOW_ANONYMOUS"),
        ({"session_cookie_secure": False}, "SESSION_COOKIE_SECURE"),
        ({"secrets_key": None}, "SECRETS_KEY"),
        ({"mail_suppress_send": True}, "MAIL_SUPPRESS_SEND"),
    ],
)
def test_unsafe_account_settings_are_refused_in_production(
    values: dict[str, object], match: str
) -> None:
    with pytest.raises(ValueError, match=match):
        production(**values)


def test_development_allows_the_temporary_flags() -> None:
    flags: dict[str, object] = {"toolchain_allow_anonymous": True, "session_cookie_secure": False}
    settings = Settings(_env_file=None, **flags)  # type: ignore[call-arg]
    assert settings.session_cookie_name == "zl_session"
    assert settings.mfa_cookie_name == "zl_mfa"


def test_session_lifetimes_default_to_the_session_policy() -> None:
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.session_idle_timeout_seconds == 24 * 3600
    assert settings.session_absolute_lifetime_seconds == 14 * 24 * 3600


def test_absolute_lifetime_cannot_be_shorter_than_idle() -> None:
    with pytest.raises(ValueError, match="ABSOLUTE_LIFETIME"):
        lifetimes = {
            "session_idle_timeout_seconds": 7200,
            "session_absolute_lifetime_seconds": 3600,
        }
        Settings(_env_file=None, **lifetimes)  # type: ignore[call-arg]


def test_blank_secrets_key_and_smtp_credentials_are_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AIPLC_SECRETS_KEY", "")
    monkeypatch.setenv("AIPLC_SMTP_PASSWORD", "")
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.secrets_key is None
    assert settings.smtp_password is None


def test_the_repository_env_file_is_found_from_any_directory() -> None:
    from aiplc_core.kernel.config import _REPO_ENV_FILE  # pyright: ignore[reportPrivateUsage]

    assert Path(__file__).resolve().parents[3] / ".env" == _REPO_ENV_FILE
