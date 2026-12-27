"""The tables the identity module owns: users, external identities, sessions, single-use tokens,
TOTP secrets and recovery codes. Spec: docs/specs/auth.md.

Foreign keys to other modules' tables (ADR-0017 rule 5):

- ``users.last_active_organization_id`` -> ``organizations.id`` (organizations),
  ``ON DELETE SET NULL``.
- ``sessions.active_organization_id`` -> ``organizations.id`` (organizations),
  ``ON DELETE SET NULL``.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from aiplc_core.kernel.db.base import Base, IdMixin, TimestampMixin, str_enum, utcnow


class TokenPurpose(StrEnum):
    EMAIL_VERIFICATION = "email_verification"
    PASSWORD_RESET = "password_reset"  # noqa: S105 - a purpose name, not a secret
    MFA_CHALLENGE = "mfa_challenge"


class User(IdMixin, TimestampMixin, Base):
    deletion_due: Mapped[datetime | None] = mapped_column(index=True)
    cancellation_hash: Mapped[bytes | None] = mapped_column(LargeBinary, unique=True)
    __tablename__ = "users"
    suspended_at: Mapped[datetime | None]
    suspension_reason: Mapped[str | None] = mapped_column(String(200))

    email: Mapped[str] = mapped_column(String(320))
    # Lower-cased form used for look-ups and uniqueness.
    email_normalized: Mapped[str] = mapped_column(String(320), unique=True)
    display_name: Mapped[str] = mapped_column(String(80))
    # Null for an account that signs in only through an external identity (later).
    password_hash: Mapped[str | None] = mapped_column(String(255))
    email_verified_at: Mapped[datetime | None]
    last_active_organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id", ondelete="SET NULL")
    )


class ExternalIdentity(IdMixin, Base):
    """A sign-in identity from another provider (Google later). Empty in B3."""

    __tablename__ = "external_identities"
    __table_args__ = (UniqueConstraint("provider", "subject"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    provider: Mapped[str] = mapped_column(String(32))
    subject: Mapped[str] = mapped_column(String(255))
    email: Mapped[str | None] = mapped_column(String(320))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class MfaMethod(StrEnum):
    TOTP = "totp"
    RECOVERY_CODE = "recovery_code"


class UserSession(IdMixin, Base):
    """A signed-in browser session. Only the SHA-256 hash of its token is stored."""

    __tablename__ = "sessions"
    __table_args__ = (
        CheckConstraint(
            "(mfa_verified_at IS NULL) = (mfa_method IS NULL)"
            " AND (mfa_method IS NULL OR mfa_method IN ('totp', 'recovery_code'))",
            name="mfa_method",
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[bytes] = mapped_column(LargeBinary(32), unique=True)
    active_organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(default=utcnow)
    idle_expires_at: Mapped[datetime]
    absolute_expires_at: Mapped[datetime]
    recent_auth_at: Mapped[datetime | None]
    # When this session last proved the second factor, and how. Never set by a password.
    mfa_verified_at: Mapped[datetime | None]
    mfa_method: Mapped[str | None] = mapped_column(String(16))
    revoked_at: Mapped[datetime | None]
    ip_address: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str | None] = mapped_column(String(256))


class AuthToken(IdMixin, Base):
    """Single-use tokens: email verification, password reset and MFA challenges."""

    __tablename__ = "auth_tokens"
    __table_args__ = (Index("ix_auth_tokens_user_purpose", "user_id", "purpose"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    purpose: Mapped[TokenPurpose] = mapped_column(str_enum(TokenPurpose, "token_purpose"))
    token_hash: Mapped[bytes] = mapped_column(LargeBinary(32), unique=True)
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class MfaTotp(TimestampMixin, Base):
    """A user's TOTP secret, encrypted with AES-GCM. ``confirmed_at`` null means setup pending."""

    __tablename__ = "mfa_totp"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    secret_encrypted: Mapped[bytes] = mapped_column(LargeBinary)
    confirmed_at: Mapped[datetime | None]
    # The last accepted 30-second step, so a code is never accepted twice.
    last_used_step: Mapped[int | None] = mapped_column(BigInteger)


class RecoveryCode(IdMixin, Base):
    __tablename__ = "recovery_codes"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    # Argon2id (salted): the codes carry about 60 bits, too few for a plain hash (ASVS 6.5.2).
    code_hash: Mapped[str] = mapped_column(String(255))
    used_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)


class RegistrationMode(Base):
    __tablename__ = "registration_mode"
    id: Mapped[int] = mapped_column(primary_key=True)
    mode: Mapped[str] = mapped_column(String(16))
    __table_args__ = (CheckConstraint("mode IN ('open','invitation','closed')", name="mode"),)


class BetaInvitation(IdMixin, Base):
    __tablename__ = "beta_invitations"
    email: Mapped[str] = mapped_column(String(320), index=True)
    token_hash: Mapped[bytes] = mapped_column(LargeBinary(32), unique=True)
    expires_at: Mapped[datetime]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    used_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]


class MfaReset(Base):
    """One outstanding recovery per account. Delete on completion or cancellation."""

    __tablename__ = "mfa_reset_requests"
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    token_hash: Mapped[bytes] = mapped_column(LargeBinary(32), unique=True)
    expires_at: Mapped[datetime]
    complete_at: Mapped[datetime | None] = mapped_column(index=True)


class TermsAcceptance(Base):
    __tablename__ = "terms_acceptances"
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    terms_version: Mapped[str] = mapped_column(String(32), primary_key=True)
    privacy_version: Mapped[str] = mapped_column(String(32), primary_key=True)
    accepted_at: Mapped[datetime] = mapped_column(default=utcnow)
