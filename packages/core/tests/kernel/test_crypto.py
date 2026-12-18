"""Tokens, token hashes and the AES-GCM SecretBox."""

import pytest

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.crypto import (
    DecryptionError,
    SecretBox,
    hash_token,
    new_secrets_key,
    new_token,
    tokens_equal,
)


def test_tokens_are_long_random_and_url_safe() -> None:
    tokens = {new_token() for _ in range(100)}
    assert len(tokens) == 100
    for token in tokens:
        assert len(token) >= 43  # 32 bytes, base64url
        assert set(token) <= set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")


def test_hash_token_is_sha256_and_compared_in_constant_time() -> None:
    digest = hash_token("abc")
    assert len(digest) == 32
    assert digest == hash_token("abc") != hash_token("abd")
    assert tokens_equal(digest, hash_token("abc"))
    assert not tokens_equal(digest, hash_token("abd"))


def test_secret_box_round_trip_is_bound_to_its_purpose() -> None:
    box = SecretBox.from_settings(Settings(_env_file=None, secrets_key=new_secrets_key()))  # type: ignore[call-arg]
    sealed = box.seal(b"JBSWY3DPEHPK3PXP", purpose="totp")
    assert b"JBSWY3DPEHPK3PXP" not in sealed
    assert box.seal(b"JBSWY3DPEHPK3PXP", purpose="totp") != sealed  # random nonce
    assert box.open(sealed, purpose="totp") == b"JBSWY3DPEHPK3PXP"
    with pytest.raises(DecryptionError):
        box.open(sealed, purpose="email")


def test_tampering_and_wrong_keys_are_detected() -> None:
    box = SecretBox.from_settings(Settings(_env_file=None, secrets_key=new_secrets_key()))  # type: ignore[call-arg]
    other = SecretBox.from_settings(Settings(_env_file=None, secrets_key=new_secrets_key()))  # type: ignore[call-arg]
    sealed = bytearray(box.seal(b"secret", purpose="p"))
    with pytest.raises(DecryptionError):
        other.open(bytes(sealed), purpose="p")
    sealed[-1] ^= 1
    with pytest.raises(DecryptionError):
        box.open(bytes(sealed), purpose="p")


def test_malformed_keys_are_refused() -> None:
    with pytest.raises(ValueError):
        SecretBox.from_settings(Settings(_env_file=None, secrets_key="too-short"))  # type: ignore[call-arg]


def test_development_falls_back_to_a_fixed_key() -> None:
    a = SecretBox.from_settings(Settings(_env_file=None))  # type: ignore[call-arg]
    b = SecretBox.from_settings(Settings(_env_file=None))  # type: ignore[call-arg]
    assert b.open(a.seal(b"x", purpose="p"), purpose="p") == b"x"
