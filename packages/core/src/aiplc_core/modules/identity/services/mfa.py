"""TOTP multi-factor authentication with recovery codes (docs/specs/auth.md §7.6).

TOTP follows RFC 6238 through pyotp (SHA-1, 6 digits, 30 s, one step of drift either way).
A code is accepted at most once: the last accepted step is stored. The secret is encrypted at
rest with AES-GCM. Recovery codes are random, shown once, stored as SHA-256 hashes.
"""

from __future__ import annotations

import asyncio
import hmac
import secrets
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass

import pyotp
from pyotp.totp import TOTP
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.crypto import SecretBox
from aiplc_core.kernel.db.base import utcnow
from aiplc_core.modules.identity.models import MfaMethod, MfaTotp, RecoveryCode, User
from aiplc_core.modules.identity.services.passwords import PasswordHasher

ISSUER = "Zoralogic"
RECOVERY_CODE_COUNT = 10
_RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I
_SEAL_PURPOSE = "totp-secret"


@dataclass(frozen=True)
class TotpSetup:
    secret: str
    otpauth_uri: str


@dataclass(frozen=True)
class CodeCheck:
    ok: bool
    #: Which factor the code was; None when it was refused.
    method: MfaMethod | None = None

    @property
    def used_recovery_code(self) -> bool:
        return self.method is MfaMethod.RECOVERY_CODE


def _normalize_recovery(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


def _new_recovery_code() -> str:
    raw = "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(12))
    return f"{raw[0:4]}-{raw[4:8]}-{raw[8:12]}".lower()


class MfaService:
    def __init__(
        self,
        box: SecretBox,
        *,
        hasher: PasswordHasher | None = None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._box = box
        self._hasher = hasher or PasswordHasher()
        self._clock = clock

    def _now(self) -> float:
        return self._clock()

    async def _totp_row(self, db: AsyncSession, user_id: uuid.UUID) -> MfaTotp | None:
        return await db.get(MfaTotp, user_id, with_for_update=True)

    async def is_enabled(self, db: AsyncSession, user_id: uuid.UUID) -> bool:
        confirmed = await db.scalar(select(MfaTotp.confirmed_at).where(MfaTotp.user_id == user_id))
        return confirmed is not None

    async def recovery_codes_remaining(self, db: AsyncSession, user_id: uuid.UUID) -> int:
        count = await db.scalar(
            select(func.count())
            .select_from(RecoveryCode)
            .where(RecoveryCode.user_id == user_id)
            .where(RecoveryCode.used_at.is_(None))
        )
        return int(count or 0)

    async def begin_setup(self, db: AsyncSession, user: User) -> TotpSetup | None:
        """A new pending secret, or ``None`` if TOTP is already enabled."""
        row = await self._totp_row(db, user.id)
        if row is not None and row.confirmed_at is not None:
            return None
        secret = pyotp.random_base32()
        sealed = self._box.seal(secret.encode("ascii"), purpose=_SEAL_PURPOSE)
        if row is None:
            db.add(MfaTotp(user_id=user.id, secret_encrypted=sealed))
        else:
            row.secret_encrypted = sealed
            row.last_used_step = None
        await db.flush()
        uri = TOTP(secret).provisioning_uri(name=user.email, issuer_name=ISSUER)
        return TotpSetup(secret=secret, otpauth_uri=uri)

    def _match_step(self, row: MfaTotp, code: str) -> int | None:
        code = code.strip().replace(" ", "")
        if len(code) != 6 or not code.isdigit():
            return None
        secret = self._box.open(row.secret_encrypted, purpose=_SEAL_PURPOSE).decode("ascii")
        totp = TOTP(secret)
        current = int(self._now()) // totp.interval
        for step in (current - 1, current, current + 1):
            if row.last_used_step is not None and step <= row.last_used_step:
                continue
            if hmac.compare_digest(totp.generate_otp(step), code):
                return step
        return None

    async def confirm_setup(
        self, db: AsyncSession, user_id: uuid.UUID, code: str
    ) -> list[str] | None:
        """Enable TOTP if ``code`` matches the pending secret; returns new recovery codes.

        Raises ``LookupError`` when no setup is pending.
        """
        row = await self._totp_row(db, user_id)
        if row is None or row.confirmed_at is not None:
            raise LookupError("no pending TOTP setup")
        step = self._match_step(row, code)
        if step is None:
            return None
        row.last_used_step = step
        row.confirmed_at = utcnow()
        return await self.regenerate_recovery_codes(db, user_id)

    async def disable(self, db: AsyncSession, user_id: uuid.UUID) -> bool:
        if not await self.is_enabled(db, user_id):
            return False
        await db.execute(delete(MfaTotp).where(MfaTotp.user_id == user_id))
        await db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user_id))
        await db.flush()
        return True

    async def regenerate_recovery_codes(self, db: AsyncSession, user_id: uuid.UUID) -> list[str]:
        await db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user_id))
        codes = [_new_recovery_code() for _ in range(RECOVERY_CODE_COUNT)]
        for code in codes:
            digest = await asyncio.to_thread(self._hasher.hash, _normalize_recovery(code))
            db.add(RecoveryCode(user_id=user_id, code_hash=digest))
        await db.flush()
        return codes

    async def verify_totp(self, db: AsyncSession, user_id: uuid.UUID, code: str) -> bool:
        row = await self._totp_row(db, user_id)
        if row is None or row.confirmed_at is None:
            return False
        step = self._match_step(row, code)
        if step is None:
            return False
        row.last_used_step = step
        await db.flush()
        return True

    async def verify_code(self, db: AsyncSession, user_id: uuid.UUID, code: str) -> CodeCheck:
        """A TOTP code or, failing that, an unused recovery code (consumed on success)."""
        if await self.verify_totp(db, user_id, code):
            return CodeCheck(ok=True, method=MfaMethod.TOTP)
        normalized = _normalize_recovery(code)
        if len(normalized) != 12:
            return CodeCheck(ok=False)
        unused = await db.scalars(
            select(RecoveryCode)
            .where(RecoveryCode.user_id == user_id)
            .where(RecoveryCode.used_at.is_(None))
            .with_for_update()
        )
        for recovery in unused:  # at most RECOVERY_CODE_COUNT salted hashes to try
            ok, _ = await asyncio.to_thread(self._hasher.verify, normalized, recovery.code_hash)
            if ok:
                recovery.used_at = utcnow()
                await db.flush()
                return CodeCheck(ok=True, method=MfaMethod.RECOVERY_CODE)
        return CodeCheck(ok=False)
