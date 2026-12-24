"""Whether two programs differ only in their named process times (``ladder-model.md`` section 4).

It works on Structured Text, so it treats a ladder's ST and an engineer's ST alike.
"""

from __future__ import annotations

from aiplc_ladder.export.tokens import Kind, Token, scan

type _Key = tuple[Kind, str]


def _logic(source: str) -> list[_Key] | None:
    """The tokens without comments, and with one mark for the value of every named time."""
    scanned = scan(source)
    if scanned.refusals:
        # Something here is not a token (a pragma, for example), so it would be missed.
        return None
    tokens = [token for token in scanned.tokens if token.kind is not Kind.COMMENT]
    keys: list[_Key] = [(token.kind, token.key) for token in tokens]
    constants = False
    for index, token in enumerate(tokens):
        if token.kind is not Kind.WORD:
            continue
        if token.key == "CONSTANT":
            constants = index > 0 and tokens[index - 1].key == "VAR"
        elif token.key == "END_VAR":
            constants = False
        elif constants and token.key == "TIME" and _is_time_value(tokens, index):
            keys[index + 2] = (Kind.LITERAL, "a named time")
    return keys


def _is_time_value(tokens: list[Token], index: int) -> bool:
    """``: TIME := T#5s ;`` and nothing longer, with ``index`` at ``TIME``."""
    after = tokens[index + 1 : index + 4]
    return (
        tokens[index - 1].text == ":"
        and len(after) == 3
        and after[0].text == ":="
        and after[1].kind is Kind.LITERAL
        and after[1].key.startswith(("T#", "TIME#"))
        and after[2].text == ";"
    )


def same_logic(a: str, b: str) -> bool:
    """Whether two ST programs are equal apart from comments and the values of named times."""
    if a == b:
        return True
    first = _logic(a)
    return first is not None and first == _logic(b)
