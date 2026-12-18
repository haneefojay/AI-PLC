"""Password rules (NIST SP 800-63B, docs/specs/auth.md §4) and Argon2id hashing."""

import pytest

from aiplc_core.modules.identity.services.passwords import (
    MAX_LENGTH,
    PasswordHasher,
    check_password,
    common_passwords,
    normalize,
)


@pytest.mark.parametrize(
    ("password", "problem"),
    [
        ("1234567", "password_too_short"),
        ("x" * (MAX_LENGTH + 1), "password_too_long"),
        ("password1", "password_too_common"),
        ("PassWord1", "password_too_common"),  # case-folded
        ("zoralogic", "password_too_common"),
        ("ada.lovelace", "password_too_common"),  # the email's local part
    ],
)
def test_rules(password: str, problem: str) -> None:
    result = check_password(password, email="Ada.Lovelace@example.com")
    assert result is not None and result.type == problem


@pytest.mark.parametrize(
    "password",
    [
        "eight ch",  # 8 characters, spaces allowed
        "x" * 64,  # at least 64 must be allowed
        "all lowercase, no digits at all",  # no composition rules
        "pässwörd-ünïcödé",
        "🔒🔑 emoji are characters",
    ],
)
def test_accepted(password: str) -> None:
    assert check_password(password) is None


def test_length_counts_characters_after_nfkc_normalisation() -> None:
    assert normalize("ﬁ") == "fi"
    short = check_password("ﬁﬁﬁ")  # 3 ligatures: 6 characters after NFKC
    assert short is not None and short.type == "password_too_short"
    assert check_password("ﬁﬁﬁﬁ x") is None  # 9 characters after NFKC


def test_blocklist_is_large_and_only_holds_passwords_long_enough_to_matter() -> None:
    blocked = common_passwords()
    assert len(blocked) > 40_000
    assert all(len(p) >= 8 for p in blocked)


def test_hash_verify_and_rehash() -> None:
    hasher = PasswordHasher()
    stored = hasher.hash("correct horse battery")
    assert stored.startswith("$argon2id$v=19$m=19456,t=2,p=1$")
    assert hasher.verify("correct horse battery", stored) == (True, None)
    assert hasher.verify("wrong horse battery", stored) == (False, None)
    # Normalisation applies to verification too.
    assert hasher.verify("correct horse battery", hasher.hash("correct horse battery"))[0]

    old = PasswordHasher(memory_kib=8192, time_cost=1).hash("correct horse battery")
    ok, upgraded = hasher.verify("correct horse battery", old)
    assert ok and upgraded is not None
    assert upgraded.startswith("$argon2id$v=19$m=19456,t=2,p=1$")


def test_unknown_accounts_verify_against_a_dummy_hash() -> None:
    assert PasswordHasher().verify("anything at all", None) == (False, None)
