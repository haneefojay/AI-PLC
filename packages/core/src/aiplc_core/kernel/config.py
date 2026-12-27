"""Application settings, loaded from environment variables prefixed with ``AIPLC_``."""

from __future__ import annotations

import ipaddress
from decimal import Decimal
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


# The repository's .env, found from this file in a source checkout, so commands run from any
# directory (``make api`` runs in apps/api) read the same file. A .env in the working directory
# overrides it; in an installed package the first path simply does not exist.
_REPO_ENV_FILE = Path(__file__).resolve().parents[5] / ".env"


class Settings(BaseSettings):
    """Runtime configuration shared by the API and the worker."""

    model_config = SettingsConfigDict(
        env_prefix="AIPLC_",
        env_file=(_REPO_ENV_FILE, ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    env: Environment = Environment.DEVELOPMENT
    log_level: str = "INFO"
    sentry_dsn: SecretStr | None = None
    metrics_directory: Path | None = None

    # Credentials come from the environment (.env); the default has none.
    database_url: str = "postgresql+psycopg://localhost:5432/aiplc"
    redis_url: str = "redis://localhost:6379/0"
    # Taskiq worker processes started by `python -m aiplc_worker` (ADR-0015).
    worker_processes: int = Field(default=1, ge=1, le=32)

    api_cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])

    # --- Accounts and sessions (B3; docs/specs/auth.md, docs/specs/session-policy.md) ------
    session_idle_timeout_seconds: int = Field(default=24 * 3600, ge=300)
    session_absolute_lifetime_seconds: int = Field(default=14 * 24 * 3600, ge=3600)
    session_cookie_secure: bool = True
    # Origins allowed to send state-changing requests (the web app's origin).
    trusted_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])
    # Peers whose X-Forwarded-For is believed (the Next.js server that rewrites /api).
    trusted_proxies: list[str] = Field(default_factory=lambda: ["127.0.0.1", "::1"])
    # Optional restriction on the peer and every forwarded hop for staff endpoints.
    admin_allowed_networks: list[str] = Field(default_factory=list)
    web_base_url: str = "http://localhost:3000"
    # 32 random bytes, base64url: encrypts TOTP secrets and queued email payloads.
    secrets_key: SecretStr | None = None

    # --- Email (B3; sent by the worker) ---------------------------------------------------
    smtp_host: str = "localhost"
    smtp_port: int = Field(default=1025, ge=1, le=65535)
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_starttls: bool = False
    smtp_ssl_tls: bool = False
    # A real mailbox on our domain from B12 (SPF, DKIM, DMARC); a placeholder until then.
    mail_from: str = "no-reply@zoralogic.example"
    mail_from_name: str = "Zoralogic"
    # Render emails but do not connect to SMTP (tests).
    mail_suppress_send: bool = False

    ai_fake: bool = False
    ai_global_monthly_budget_usd: float = Field(default=0, ge=0, allow_inf_nan=False)
    ai_input_usd_per_million: Decimal = Field(default=Decimal(0), ge=0, le=100000)
    ai_spec_input_usd_per_million: Decimal = Field(default=Decimal(0), ge=0, le=100000)
    ai_output_usd_per_million: Decimal = Field(default=Decimal(0), ge=0, le=100000)
    ai_spec_output_usd_per_million: Decimal = Field(default=Decimal(0), ge=0, le=100000)
    ai_round_cap: int = Field(default=5, ge=1, le=5)
    # Current models think before they answer, and the thinking counts as output.
    ai_max_output_tokens: int = Field(default=16_000, ge=1_000, le=64_000)
    ai_spec_max_output_tokens: int = Field(default=8_000, ge=1_000, le=64_000)
    ai_timeout_seconds: float = Field(default=300, gt=0, le=900)
    ai_spec_model: str | None = None
    ai_provider: AIProvider = AIProvider.ANTHROPIC
    ai_model: str | None = None
    ai_monthly_budget_usd: float = Field(default=10.0, ge=0, allow_inf_nan=False)

    # Provider keys use the providers' conventional variable names (no prefix).
    anthropic_api_key: SecretStr | None = Field(default=None, validation_alias="ANTHROPIC_API_KEY")
    openai_api_key: SecretStr | None = Field(default=None, validation_alias="OPENAI_API_KEY")

    # --- PLC toolchain (B1; docs/specs/toolchain.md) ------------------------------------
    # Images are pinned in aiplc_plc.pins; these settings only override them.
    compiler_image: str = "aiplc/strucpp:1.0.0"
    compile_timeout_seconds: float = Field(default=10.0, gt=0, le=60)
    compile_test_timeout_seconds: float = Field(default=60.0, gt=0, le=600)
    dev_container_timeout_seconds: float | None = Field(default=None, gt=0, le=600)
    compile_rate_limit: int = Field(default=30, ge=1)
    compile_rate_window_seconds: int = Field(default=60, ge=1)
    # Validating and compiling ladder models (B6; docs/specs/ladder-model.md section 5).
    ladder_rate_limit: int = Field(default=120, ge=1)
    ladder_rate_window_seconds: int = Field(default=60, ge=1)
    # Program exports (B8; docs/specs/export.md section 1).
    export_rate_limit: int = Field(default=60, ge=1)
    export_rate_window_seconds: int = Field(default=60, ge=1)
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

    # --- Runs (B4; docs/specs/runs.md, ADR-0016) -----------------------------------------
    # The sandbox driver image (`make sandbox-image`); the runtime image is plc_runtime_image.
    sandbox_image: str = "aiplc/sandbox:0.8.0"
    # Default quotas (docs/specs/runs.md section 5); overrides live in the usage module.
    runs_concurrent_limit: int = Field(default=1, ge=1, le=100)
    runs_daily_limit: int = Field(default=50, ge=1, le=100_000)
    # Long runs on real process times (section 12) are counted apart from the others.
    long_runs_concurrent_limit: int = Field(default=1, ge=1, le=100)
    # Cap on any run's wall-clock limit; the run stream's reclaim timeout must exceed it.
    run_time_limit_max_seconds: int = Field(default=3600, ge=60, le=3 * 3600)
    long_run_time_limit_max_seconds: int = Field(default=2 * 3600, ge=60, le=3 * 3600)
    # Reclaim (idle) timeout of the run stream. Unset: the cap plus a 5-minute margin.
    run_idle_timeout_seconds: int | None = Field(default=None, ge=120)
    # Run worker processes per server (`make run-worker`); each runs one run at a time.
    run_worker_processes: int = Field(default=1, ge=1, le=32)
    # The same for long runs (`python -m aiplc_worker long-runs`).
    long_run_worker_processes: int = Field(default=1, ge=1, le=32)
    # Seconds a run worker may go without a heartbeat before its run is declared lost.
    run_heartbeat_timeout_seconds: int = Field(default=90, ge=30, le=3600)
    # How long the run worker waits for the current run on shutdown before ending it `error`.
    run_shutdown_grace_seconds: int = Field(default=20, ge=1, le=600)
    # Sandbox resource limits (both containers of a pair; ADR-0016 section 1).
    sandbox_runtime_memory_mb: int = Field(default=768, ge=256, le=8192)
    sandbox_driver_memory_mb: int = Field(default=256, ge=128, le=4096)
    sandbox_cpus: float = Field(default=1.0, gt=0, le=8)

    # --- The site (B9; docs/specs/deploy-protocol.md section 8, ADR-0021) -------------------
    # Set only on the machine that is connected to the rig. It turns on registering a target and
    # approving a deployment, and names the site for its worker.
    site_id: str | None = Field(default=None, pattern=r"^[a-z0-9-]{3,48}$")
    # Networks from which this instance takes a registration or an approval.
    site_approval_addresses: list[str] = Field(default_factory=lambda: ["127.0.0.1/32", "::1/128"])
    # Shared with the web server at the rig, which vouches for the address of each request.
    site_web_secret: SecretStr | None = Field(default=None, min_length=32)
    # The runtime at the rig. Never a value a user can type.
    site_runtime_url: str | None = Field(default=None, pattern=r"^https://")
    site_runtime_username: str = "aiplc"
    site_runtime_password: SecretStr | None = None
    site_runtime_ca_file: Path | None = None
    # The I/O board as the runtime sees it: rtu:/dev/ttyRIG, or tcp:host:port.
    site_board_link: str | None = None

    @property
    def run_idle_timeout_effective_seconds(self) -> int:
        """The run stream's reclaim timeout: the setting, or the run time cap plus 5 minutes."""
        if self.run_idle_timeout_seconds is not None:
            return self.run_idle_timeout_seconds
        return self.run_time_limit_max_seconds + 300

    @property
    def long_run_idle_timeout_seconds(self) -> int:
        return self.long_run_time_limit_max_seconds + 300

    @field_validator(
        "plc_runtime_password",
        "plc_runtime_ca_file",
        "secrets_key",
        "sentry_dsn",
        "metrics_directory",
        "smtp_username",
        "smtp_password",
        "run_idle_timeout_seconds",
        "site_id",
        "site_web_secret",
        "site_runtime_url",
        "site_runtime_password",
        "site_runtime_ca_file",
        "site_board_link",
        mode="before",
    )
    @classmethod
    def _blank_is_unset(cls, value: object) -> object:
        # `.env.example` lists these keys with empty values; an empty value means "not set".
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("metrics_directory")
    @classmethod
    def _local_metrics_path(cls, path: Path | None) -> Path | None:
        return _REPO_ENV_FILE.parent / path if path is not None else None

    @field_validator("admin_allowed_networks")
    @classmethod
    def _admin_networks(cls, value: list[str]) -> list[str]:
        for entry in value:
            ipaddress.ip_network(entry)
        return value

    @field_validator("site_approval_addresses")
    @classmethod
    def _networks(cls, value: list[str]) -> list[str]:
        for entry in value:
            if ipaddress.ip_network(entry).num_addresses > 2**16:
                raise ValueError(f"{entry} is too wide: list the addresses at the rig")
        return value

    @model_validator(mode="after")
    def _run_reclaim_after_the_longest_run(self) -> Self:
        # A running run must never be reclaimed and delivered to another worker (ADR-0016 §3).
        if self.run_idle_timeout_effective_seconds <= self.run_time_limit_max_seconds:
            raise ValueError(
                "AIPLC_RUN_IDLE_TIMEOUT_SECONDS must be larger than "
                "AIPLC_RUN_TIME_LIMIT_MAX_SECONDS"
            )
        return self

    @model_validator(mode="after")
    def _runtime_tls_on_in_production(self) -> Self:
        if self.env is Environment.PRODUCTION and not self.plc_runtime_tls_verify:
            raise ValueError("AIPLC_PLC_RUNTIME_TLS_VERIFY cannot be false in production")
        return self

    @model_validator(mode="after")
    def _accounts_safe_in_production(self) -> Self:
        if self.session_absolute_lifetime_seconds < self.session_idle_timeout_seconds:
            raise ValueError(
                "AIPLC_SESSION_ABSOLUTE_LIFETIME_SECONDS must not be shorter than the idle timeout"
            )
        if self.env is not Environment.PRODUCTION:
            return self
        if not self.session_cookie_secure:
            raise ValueError("AIPLC_SESSION_COOKIE_SECURE cannot be false in production")
        if self.secrets_key is None:
            raise ValueError("AIPLC_SECRETS_KEY is required in production")
        if self.mail_suppress_send:
            raise ValueError("AIPLC_MAIL_SUPPRESS_SEND cannot be true in production")
        return self

    @property
    def session_cookie_name(self) -> str:
        return "__Host-zl_session" if self.is_production else "zl_session"

    @property
    def mfa_cookie_name(self) -> str:
        return "__Host-zl_mfa" if self.is_production else "zl_mfa"

    def container_timeout(self, standard: float) -> float:
        """VFS can copy hundreds of MB per container. Only opt in on development hosts."""
        if self.env == Environment.DEVELOPMENT and self.dev_container_timeout_seconds:
            return max(standard, self.dev_container_timeout_seconds)
        return standard

    @property
    def is_production(self) -> bool:
        return self.env is Environment.PRODUCTION


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings (cached after the first call)."""
    return Settings()
