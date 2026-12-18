"""Password rules and hashing (docs/specs/auth.md §4).

Rules follow NIST SP 800-63B: NFKC normalisation, 8 to 128 characters, no composition rules,
and a blocklist of common passwords checked locally (no external calls). Hashing is Argon2id
through pwdlib, with the OWASP Password Storage Cheat Sheet's parameters; hashes made with
other parameters are upgraded at the next successful sign-in (``verify_and_update``).
"""

from __future__ import annotations

import gzip
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from importlib import resources

from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

MIN_LENGTH = 8
MAX_LENGTH = 128

# OWASP: Argon2id, m=19 MiB, t=2, p=1.
ARGON2_MEMORY_KIB = 19_456
ARGON2_TIME_COST = 2
ARGON2_PARALLELISM = 1


@dataclass(frozen=True)
class PasswordProblem:
    type: str
    message: str


def normalize(password: str) -> str:
    return unicodedata.normalize("NFKC", password)


@lru_cache(maxsize=1)
def common_passwords() -> frozenset[str]:
    """The bundled blocklist: the 100 000 most common passwords (NCSC list via SecLists),
    NFKC-normalised and case-folded, keeping those long enough to pass the length rule."""
    data = resources.files("aiplc_core.modules.identity").joinpath("data/common-passwords.txt.gz")
    with data.open("rb") as raw, gzip.open(raw, "rt", encoding="utf-8") as text:
        return frozenset(line.strip() for line in text if line.strip())


def check_password(password: str, *, email: str | None = None) -> PasswordProblem | None:
    """The first rule ``password`` breaks, or ``None``."""
    value = normalize(password)
    if len(value) < MIN_LENGTH:
        return PasswordProblem("password_too_short", f"Use at least {MIN_LENGTH} characters.")
    if len(value) > MAX_LENGTH:
        return PasswordProblem("password_too_long", f"Use at most {MAX_LENGTH} characters.")
    folded = value.casefold()
    context = {"zoralogic"}
    if email:
        address = email.casefold()
        context |= {address, address.split("@", 1)[0]}
    if folded in context or folded in common_passwords():
        return PasswordProblem(
            "password_too_common", "This password is too common. Choose another."
        )
    return None


class PasswordHasher:
    def __init__(
        self,
        *,
        memory_kib: int = ARGON2_MEMORY_KIB,
        time_cost: int = ARGON2_TIME_COST,
        parallelism: int = ARGON2_PARALLELISM,
    ) -> None:
        self._hash = PasswordHash(
            (Argon2Hasher(memory_cost=memory_kib, time_cost=time_cost, parallelism=parallelism),)
        )
        # Checked when the account is unknown, so sign-in takes as long either way.
        self._dummy = self._hash.hash("dummy password for timing equalisation")

    def hash(self, password: str) -> str:
        return self._hash.hash(normalize(password))

    def verify(self, password: str, password_hash: str | None) -> tuple[bool, str | None]:
        """``(ok, new_hash)``; ``new_hash`` is set when the stored hash needs upgrading.

        With no hash (unknown account, or an account without a password) the dummy hash is
        checked anyway and the answer is ``False``.
        """
        if password_hash is None:
            self._hash.verify(normalize(password), self._dummy)
            return False, None
        return self._hash.verify_and_update(normalize(password), password_hash)

    def burn(self, password: str) -> None:
        """Spend the same time as a real verification (for responses that must not differ)."""
        self._hash.verify(normalize(password), self._dummy)
