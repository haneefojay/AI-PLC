"""Small cryptographic helpers built on maintained libraries (never our own primitives).

- ``hash_token``: SHA-256 of a high-entropy random token, for storing session, email and
  recovery tokens. A fast hash is right here: the input is 256 random bits, not a password.
- ``new_token``: 32 random bytes from ``secrets``, URL-safe.
- ``SecretBox``: AES-256-GCM (``cryptography``) for secrets that must be read back: TOTP
  secrets at rest and queued email payloads. Each value gets a fresh 96-bit nonce and is bound
  to a purpose string (associated data), so a value sealed for one purpose cannot be opened as
  another.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import secrets

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.logging import get_logger

log = get_logger("aiplc.crypto")

TOKEN_BYTES = 32
_NONCE_BYTES = 12
_VERSION = b"\x01"
# Development and test only: production refuses to start without AIPLC_SECRETS_KEY.
_DEVELOPMENT_KEY = hashlib.sha256(b"aiplc development key - never use in production").digest()


def new_token() -> str:
    """A new random token (32 bytes, base64url, 43 characters)."""
    return secrets.token_urlsafe(TOKEN_BYTES)


def hash_token(token: str) -> bytes:
    """SHA-256 of a token, as stored in the database."""
    return hashlib.sha256(token.encode("utf-8")).digest()


def tokens_equal(a: bytes, b: bytes) -> bool:
    return hmac.compare_digest(a, b)


def new_secrets_key() -> str:
    """A new value for ``AIPLC_SECRETS_KEY``."""
    return base64.urlsafe_b64encode(secrets.token_bytes(32)).decode("ascii").rstrip("=")


def _decode_key(value: str) -> bytes:
    padded = value + "=" * (-len(value) % 4)
    try:
        key = base64.urlsafe_b64decode(padded)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("AIPLC_SECRETS_KEY must be base64url") from exc
    if len(key) != 32:
        raise ValueError("AIPLC_SECRETS_KEY must decode to 32 bytes")
    return key


class DecryptionError(Exception):
    """A sealed value was tampered with, sealed for another purpose, or under another key."""


class SecretBox:
    def __init__(self, key: bytes) -> None:
        if len(key) != 32:
            raise ValueError("SecretBox needs a 32-byte key")
        self._aead = AESGCM(key)

    @classmethod
    def from_settings(cls, settings: Settings) -> SecretBox:
        if settings.secrets_key is None:
            log.warning("secrets_key.development_default")
            return cls(_DEVELOPMENT_KEY)
        return cls(_decode_key(settings.secrets_key.get_secret_value()))

    def seal(self, plaintext: bytes, *, purpose: str) -> bytes:
        nonce = secrets.token_bytes(_NONCE_BYTES)
        return _VERSION + nonce + self._aead.encrypt(nonce, plaintext, purpose.encode())

    def open(self, sealed: bytes, *, purpose: str) -> bytes:
        if len(sealed) < 1 + _NONCE_BYTES + 16 or sealed[:1] != _VERSION:
            raise DecryptionError("not a sealed value")
        nonce, ciphertext = sealed[1 : 1 + _NONCE_BYTES], sealed[1 + _NONCE_BYTES :]
        try:
            return self._aead.decrypt(nonce, ciphertext, purpose.encode())
        except InvalidTag as exc:
            raise DecryptionError("sealed value could not be opened") from exc
