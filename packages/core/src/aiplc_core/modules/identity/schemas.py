"""``auth.v1`` request and response models (the API contract): docs/specs/auth.md."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field, StringConstraints, model_validator

# Passwords are checked by the service (NIST rules, auth.md §4); the schema only bounds size.
Password = Annotated[str, StringConstraints(min_length=1, max_length=1024)]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Token = Annotated[str, StringConstraints(min_length=1, max_length=256)]
Code = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]


class Accepted(BaseModel):
    status: Literal["accepted"] = "accepted"


class RegisterRequest(BaseModel):
    beta_token: Token | None = None
    email: EmailStr = Field(max_length=320)
    password: Password
    display_name: DisplayName


class TokenRequest(BaseModel):
    token: Token


class SignInRequest(BaseModel):
    email: EmailStr = Field(max_length=320)
    password: Password


class SignInResponse(BaseModel):
    status: Literal["signed_in", "mfa_required"]


class MfaSignInRequest(BaseModel):
    code: Code = Field(description="A 6-digit TOTP code or a recovery code.")


class PasswordResetRequest(BaseModel):
    email: EmailStr = Field(max_length=320)


class PasswordResetConfirm(BaseModel):
    token: Token
    new_password: Password


class PasswordChange(BaseModel):
    current_password: Password
    new_password: Password


class ReauthenticateRequest(BaseModel):
    password: Password | None = None
    code: Code | None = None

    @model_validator(mode="after")
    def _exactly_one(self) -> ReauthenticateRequest:
        if (self.password is None) == (self.code is None):
            raise ValueError("Give exactly one of password or code.")
        return self


class SessionInfo(BaseModel):
    id: uuid.UUID
    created_at: datetime
    last_seen_at: datetime
    idle_expires_at: datetime
    absolute_expires_at: datetime
    ip_address: str | None
    user_agent: str | None
    current: bool


class SessionList(BaseModel):
    items: list[SessionInfo]


class MfaStatus(BaseModel):
    totp_enabled: bool
    recovery_codes_remaining: int


class TotpSetupResponse(BaseModel):
    secret: str = Field(description="Base32 secret, for manual entry.")
    otpauth_uri: str = Field(description="For a QR code in authenticator apps.")


class CodeRequest(BaseModel):
    code: Code


class RecoveryCodes(BaseModel):
    recovery_codes: list[str] = Field(description="Shown once. Each works once.")


class RecoveryProof(TokenRequest):
    password: Password
