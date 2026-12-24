"""What a deployment needs to know about a program: its name and the addresses it uses."""

from __future__ import annotations

from dataclasses import dataclass

from aiplc_ladder.export.reader import normal_address
from aiplc_ladder.export.tokens import Kind, RefusalCode, scan

#: After one of these, text could be missed: the rest of the program, or code inside a pragma.
_UNREAD = frozenset({RefusalCode.UNREADABLE, RefusalCode.CHARACTERS, RefusalCode.PRAGMA})


@dataclass(frozen=True)
class ProgramOutline:
    #: The name after the first ``PROGRAM``, as written.
    name: str
    #: Every input and output address in the program, as ``%IX0.0``.
    addresses: frozenset[str]
    #: Address by variable (``START_PB AT %IX0.0``), names in upper case.
    located: dict[str, str]


def outline(source: str) -> ProgramOutline | None:
    """The outline of an ST program, or None when some of it cannot be read."""
    scanned = scan(source)
    if any(refusal.code in _UNREAD for refusal in scanned.refusals):
        return None
    tokens = [token for token in scanned.tokens if token.kind is not Kind.COMMENT]
    name: str | None = None
    addresses: set[str] = set()
    located: dict[str, str] = {}
    for index, token in enumerate(tokens):
        if token.kind is Kind.WORD and token.key == "PROGRAM" and name is None:
            following = tokens[index + 1] if index + 1 < len(tokens) else None
            if following is not None and following.kind is Kind.WORD:
                name = following.text
        if token.kind is not Kind.ADDRESS or token.key.startswith("%M"):
            continue
        address = normal_address(token.text)
        if address is None:
            return None
        addresses.add(address)
        if index >= 2 and tokens[index - 1].key == "AT":
            located[tokens[index - 2].key] = address
    return None if name is None else ProgramOutline(name, frozenset(addresses), located)
