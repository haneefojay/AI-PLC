"""Split Structured Text into tokens (``export.md`` section 4).

Every character of the source belongs to one token or to the white space between two, so the text
around a declaration can be cut out exactly. What other tools read differently from our compiler
(nested comments, pragmas, unusual line breaks) is found here and becomes a :class:`Refusal`.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from enum import StrEnum


class RefusalCode(StrEnum):
    DIRECT_ADDRESS = "direct_address"
    SHARED_ADDRESS = "shared_address"
    MEMORY_ADDRESS = "memory_address"
    GLOBAL_VARIABLES = "global_variables"
    UNSUPPORTED_DECLARATION = "unsupported_declaration"
    UNSUPPORTED_INITIAL_VALUE = "unsupported_initial_value"
    NESTED_COMMENT = "nested_comment"
    UNSUPPORTED_COMMENT = "unsupported_comment"
    PRAGMA = "pragma"
    CHARACTERS = "characters"
    UNREADABLE = "unreadable"


@dataclass(frozen=True)
class Refusal:
    """One reason why a program has no PLCopen XML export."""

    code: RefusalCode
    message: str
    line: int | None = None


class Kind(StrEnum):
    WORD = "word"
    LITERAL = "literal"
    STRING = "string"
    ADDRESS = "address"
    SYMBOL = "symbol"
    COMMENT = "comment"


@dataclass(frozen=True)
class Token:
    kind: Kind
    text: str
    start: int
    end: int
    line: int

    @property
    def key(self) -> str:
        """The text for comparisons: IEC names and keywords do not depend on case."""
        return self.text if self.kind is Kind.STRING else self.text.upper()


@dataclass(frozen=True)
class Scan:
    #: The source with ``\\r\\n`` as ``\\n``. Token positions refer to this text.
    text: str
    tokens: tuple[Token, ...]
    refusals: tuple[Refusal, ...]


#: Characters XML 1.0 cannot hold, and line breaks that tools disagree about: after one of them,
#: a ``//`` comment has ended for some tools and not for others.
_FORBIDDEN = re.compile(
    "[^\t\n\x20-\x7e\xa0-\u2027\u202a-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]"
)
_TOKEN = re.compile(
    r"""
      (?P<space>[ \t\n]+)
    | (?P<line_comment>//[^\n]*)
    | (?P<c_comment>/\*)
    | (?P<comment>\(\*)
    | (?P<pragma>\{[^}]*\}?)
    | (?P<string>'(?:\$.|[^'$\n])*'|"(?:\$.|[^"$\n])*")
    | (?P<address>%[A-Za-z0-9_.*]*)
    | (?P<literal>[A-Za-z0-9_]+\#[+-]?[A-Za-z0-9_]+(?:\.[0-9][A-Za-z0-9_]*)?|[0-9][A-Za-z0-9_]*)
    | (?P<word>[A-Za-z_][A-Za-z0-9_]*)
    | (?P<symbol>:=|\*\*|<=|>=|<>|=>|\.\.|[-+*/=<>()\[\],;:.&^\#])
    """,
    re.VERBOSE,
)
_COMMENT_MARK = re.compile(r"\(\*|\*\)")
_KINDS = {
    "string": Kind.STRING,
    "address": Kind.ADDRESS,
    "literal": Kind.LITERAL,
    "word": Kind.WORD,
    "symbol": Kind.SYMBOL,
    "line_comment": Kind.COMMENT,
}


def _comment_end(text: str, start: int) -> tuple[int | None, bool]:
    """Where the comment that opens at ``start`` ends, and whether it holds another one."""
    depth, nested = 1, False
    for mark in _COMMENT_MARK.finditer(text, start + 2):
        if mark.group() == "(*":
            depth, nested = depth + 1, True
            continue
        depth -= 1
        if depth == 0:
            return mark.end(), nested
    return None, nested


def scan(source: str) -> Scan:
    """The tokens of ``source``. Reading stops at text that has no meaning in ST."""
    text = source.replace("\r\n", "\n")

    if (bad := _FORBIDDEN.search(text)) is not None:
        message = f"The program has the character U+{ord(bad.group()):04X}, which is not allowed."
        line = text.count("\n", 0, bad.start()) + 1
        return Scan(text, (), (Refusal(RefusalCode.CHARACTERS, message, line),))

    refusals: list[Refusal] = []
    tokens: list[Token] = []
    position, line = 0, 1
    while position < len(text):
        match = _TOKEN.match(text, position)
        name = match.lastgroup if match else None
        end = match.end() if match else position
        kind = _KINDS.get(name or "")
        if match is None or name is None:
            message = f"{text[position]!r} is not Structured Text."
            refusals.append(Refusal(RefusalCode.UNREADABLE, message, line))
            break
        if name == "comment":
            found, nested = _comment_end(text, position)
            if found is None:
                refusals.append(Refusal(RefusalCode.UNREADABLE, "A comment has no end.", line))
                break
            if nested:
                message = "A comment is inside another comment."
                refusals.append(Refusal(RefusalCode.NESTED_COMMENT, message, line))
            end, kind = found, Kind.COMMENT
        elif name == "c_comment":
            refusals.append(
                Refusal(RefusalCode.UNSUPPORTED_COMMENT, "The program has a /* */ comment.", line)
            )
            closes = text.find("*/", position + 2)
            end = len(text) if closes < 0 else closes + 2
        elif name == "pragma":
            refusals.append(Refusal(RefusalCode.PRAGMA, "The program has a pragma ({…}).", line))
        if kind is not None:
            tokens.append(Token(kind, text[position:end], position, end, line))
        line += text.count("\n", position, end)
        position = end
    return Scan(text, tuple(tokens), tuple(refusals))
