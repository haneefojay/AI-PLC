"""The assertion language: tokenizer, parser and abstract syntax tree.

Grammar and semantics: ``docs/specs/plant-format.md`` §7. Parsing happens when a plant loads, so
a malformed expression rejects the plant before anything runs. :func:`render` turns a tree back
into canonical text (used to show the safety rules as evaluated).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

CompareOp = Literal["=", "<>", "<", "<=", ">", ">="]


class AssertionSyntaxError(ValueError):
    """An expression that does not follow the grammar. ``position`` is the offset in the text."""

    def __init__(self, message: str, position: int) -> None:
        super().__init__(f"{message} (at character {position + 1})")
        self.position = position


# --- Tree --------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Signal:
    name: str


@dataclass(frozen=True)
class Const:
    value: bool | float


@dataclass(frozen=True)
class Not:
    operand: Expr


@dataclass(frozen=True)
class And:
    operands: tuple[Expr, ...]


@dataclass(frozen=True)
class Or:
    operands: tuple[Expr, ...]


@dataclass(frozen=True)
class Compare:
    op: CompareOp
    left: Expr
    right: Expr


Expr = Signal | Const | Not | And | Or | Compare


@dataclass(frozen=True)
class Always:
    condition: Expr


@dataclass(frozen=True)
class Never:
    condition: Expr


@dataclass(frozen=True)
class Eventually:
    condition: Expr
    within_ms: int
    trigger: Expr | None = None


@dataclass(frozen=True)
class After:
    trigger: Expr
    within_ms: int
    condition: Expr
    until: Expr | None = None


@dataclass(frozen=True)
class Once:
    """Like :class:`After`, but a trigger that ends (a button press) does not end the check."""

    trigger: Expr
    within_ms: int
    condition: Expr
    until: Expr | None = None


@dataclass(frozen=True)
class Holds:
    condition: Expr
    for_ms: int
    trigger: Expr
    until: Expr | None = None


@dataclass(frozen=True)
class AlwaysBefore:
    """``always(condition)`` over ``[0, before_ms)``. Not in the grammar: used by ``SR-STARTUP``."""

    condition: Expr
    before_ms: int | None


Temporal = Always | Never | Eventually | After | Once | Holds | AlwaysBefore


def signals_in(node: Expr | Temporal) -> set[str]:
    """Every signal name an expression or assertion refers to."""
    match node:
        case Signal(name):
            return {name}
        case Const():
            return set()
        case Not(operand):
            return signals_in(operand)
        case And(operands) | Or(operands):
            return set[str]().union(*(signals_in(operand) for operand in operands))
        case Compare(_, left, right):
            return signals_in(left) | signals_in(right)
        case Always(condition) | Never(condition) | AlwaysBefore(condition, _):
            return signals_in(condition)
        case Eventually(condition, _, trigger):
            return signals_in(condition) | (signals_in(trigger) if trigger else set())
        case (
            After(trigger, _, condition, until)
            | Once(trigger, _, condition, until)
            | Holds(condition, _, trigger, until)
        ):
            names = signals_in(trigger) | signals_in(condition)
            return names | (signals_in(until) if until else set())


# --- Tokenizer ---------------------------------------------------------------------------------

_TOKEN = re.compile(
    r"""
    (?P<space>\s+)
  | (?P<duration>\d+(?:\.\d+)?\s*(?:ms|s|m)\b)
  | (?P<number>\d+(?:\.\d+)?)
  | (?P<name>[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?)
  | (?P<op><>|<=|>=|=|<|>)
  | (?P<punct>[(),:])
    """,
    re.VERBOSE,
)

_KEYWORDS = {
    "always",
    "never",
    "eventually",
    "after",
    "until",
    "within",
    "and",
    "or",
    "not",
    "true",
    "false",
}
_DURATION = re.compile(r"(\d+(?:\.\d+)?)\s*(ms|s|m)")
_UNIT_MS = {"ms": 1.0, "s": 1000.0, "m": 60_000.0}


@dataclass(frozen=True)
class _Token:
    kind: Literal["duration", "number", "name", "keyword", "op", "punct", "end"]
    text: str
    position: int


def _tokenize(text: str) -> list[_Token]:
    tokens: list[_Token] = []
    position = 0
    while position < len(text):
        match = _TOKEN.match(text, position)
        if match is None:
            raise AssertionSyntaxError(f"unexpected character {text[position]!r}", position)
        kind = match.lastgroup
        value = match.group()
        if kind == "name" and value.lower() in _KEYWORDS:
            tokens.append(_Token("keyword", value.lower(), position))
        elif kind in ("duration", "number", "name", "op", "punct"):
            tokens.append(_Token(kind, value, position))  # type: ignore[arg-type]
        position = match.end()
    tokens.append(_Token("end", "", len(text)))
    return tokens


def parse_duration_ms(text: str) -> int:
    match = _DURATION.fullmatch(text.strip())
    if match is None:
        raise ValueError(f"not a duration: {text!r}")
    return round(float(match.group(1)) * _UNIT_MS[match.group(2)])


# --- Parser ------------------------------------------------------------------------------------


class _Parser:
    def __init__(self, text: str) -> None:
        self._tokens = _tokenize(text)
        self._index = 0

    @property
    def _current(self) -> _Token:
        return self._tokens[self._index]

    def _advance(self) -> _Token:
        token = self._current
        self._index += 1
        return token

    def _accept(self, kind: str, text: str | None = None) -> _Token | None:
        token = self._current
        if token.kind == kind and (text is None or token.text == text):
            return self._advance()
        return None

    def _expect(self, kind: str, text: str | None = None) -> _Token:
        token = self._accept(kind, text)
        if token is None:
            wanted = repr(text) if text else kind
            found = repr(self._current.text) if self._current.text else "the end"
            raise AssertionSyntaxError(f"expected {wanted}, found {found}", self._current.position)
        return token

    def assertion(self) -> Temporal:
        result = self._temporal()
        if self._current.kind != "end":
            raise AssertionSyntaxError(
                f"unexpected {self._current.text!r} after the assertion", self._current.position
            )
        return result

    def _temporal(self) -> Temporal:
        if self._accept("keyword", "always"):
            return Always(self._parenthesised())
        if self._accept("keyword", "never"):
            return Never(self._parenthesised())
        if self._accept("keyword", "eventually"):
            self._expect("punct", "(")
            condition = self._expr()
            within = self._within()
            self._expect("punct", ")")
            trigger = self._expr() if self._accept("keyword", "after") else None
            return Eventually(condition, within, trigger)
        if self._accept("keyword", "after"):
            self._expect("punct", "(")
            trigger = self._expr()
            within = self._within()
            self._expect("punct", ")")
            condition = self._expr()
            return After(trigger, within, condition, self._until())
        if self._word("once"):
            self._expect("punct", "(")
            trigger = self._expr()
            within = self._within()
            self._expect("punct", ")")
            condition = self._expr()
            return Once(trigger, within, condition, self._until())
        if self._word("holds"):
            self._expect("punct", "(")
            condition = self._expr()
            self._expect("punct", ",")
            if not self._word("for"):
                raise AssertionSyntaxError("expected 'for'", self._current.position)
            length = self._duration_after_colon()
            self._expect("punct", ")")
            self._expect("keyword", "after")
            trigger = self._expr()
            return Holds(condition, length, trigger, self._until())
        raise AssertionSyntaxError(
            "an assertion starts with always, never, eventually, after, once or holds",
            self._current.position,
        )

    def _word(self, word: str) -> bool:
        """Accept a word that is a keyword only here: elsewhere it may be a tag."""
        if self._current.kind == "name" and self._current.text.lower() == word:
            self._advance()
            return True
        return False

    def _until(self) -> Expr | None:
        return self._expr() if self._accept("keyword", "until") else None

    def _parenthesised(self) -> Expr:
        self._expect("punct", "(")
        expr = self._expr()
        self._expect("punct", ")")
        return expr

    def _within(self) -> int:
        self._expect("punct", ",")
        self._expect("keyword", "within")
        return self._duration_after_colon()

    def _duration_after_colon(self) -> int:
        self._expect("punct", ":")
        return parse_duration_ms(self._expect("duration").text)

    def _expr(self) -> Expr:
        operands = [self._term()]
        while self._accept("keyword", "or"):
            operands.append(self._term())
        return operands[0] if len(operands) == 1 else Or(tuple(operands))

    def _term(self) -> Expr:
        operands = [self._factor()]
        while self._accept("keyword", "and"):
            operands.append(self._factor())
        return operands[0] if len(operands) == 1 else And(tuple(operands))

    def _factor(self) -> Expr:
        if self._accept("keyword", "not"):
            return Not(self._factor())
        left = self._operand()
        op = self._accept("op")
        if op is None:
            return left
        return Compare(op.text, left, self._operand())  # type: ignore[arg-type]

    def _operand(self) -> Expr:
        token = self._current
        if self._accept("punct", "("):
            expr = self._expr()
            self._expect("punct", ")")
            return expr
        if self._accept("keyword", "true"):
            return Const(True)
        if self._accept("keyword", "false"):
            return Const(False)
        if self._accept("number"):
            return Const(float(token.text))
        if self._accept("name"):
            return Signal(token.text)
        found = repr(token.text) if token.text else "the end"
        raise AssertionSyntaxError(f"expected a signal or a value, found {found}", token.position)


def parse_assertion(text: str) -> Temporal:
    """Parse one assertion. Raises :class:`AssertionSyntaxError` with a position."""
    return _Parser(text).assertion()


# --- Rendering ---------------------------------------------------------------------------------


def _duration(ms: int) -> str:
    return f"{ms / 1000:g}s" if ms % 1000 == 0 else f"{ms}ms"


def _value(value: bool | float) -> str:
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    return f"{value:g}"


def render_expr(expr: Expr, parent: int = 0) -> str:
    """Canonical text. ``parent`` is the binding strength of the enclosing operator."""
    match expr:
        case Signal(name):
            return name
        case Const(value):
            return _value(value)
        case Not(operand):
            return f"not {render_expr(operand, 3)}"
        case Compare(op, left, right):
            text = f"{render_expr(left, 4)} {op} {render_expr(right, 4)}"
            return f"({text})" if parent > 3 else text
        case And(operands):
            text = " and ".join(render_expr(operand, 2) for operand in operands)
            return f"({text})" if parent > 2 else text
        case Or(operands):
            text = " or ".join(render_expr(operand, 1) for operand in operands)
            return f"({text})" if parent > 1 else text


def render(node: Temporal) -> str:
    match node:
        case Always(condition):
            return f"always({render_expr(condition)})"
        case Never(condition):
            return f"never({render_expr(condition)})"
        case Eventually(condition, within_ms, trigger):
            text = f"eventually({render_expr(condition)}, within: {_duration(within_ms)})"
            return f"{text} after {render_expr(trigger)}" if trigger is not None else text
        case After(trigger, within_ms, condition, until) | Once(
            trigger, within_ms, condition, until
        ):
            text = (
                f"{'after' if isinstance(node, After) else 'once'}({render_expr(trigger)}, "
                f"within: {_duration(within_ms)}) {render_expr(condition)}"
            )
            return f"{text} until {render_expr(until)}" if until is not None else text
        case Holds(condition, for_ms, trigger, until):
            text = (
                f"holds({render_expr(condition)}, for: {_duration(for_ms)}) "
                f"after {render_expr(trigger)}"
            )
            return f"{text} until {render_expr(until)}" if until is not None else text
        case AlwaysBefore(condition, before_ms):
            text = f"always({render_expr(condition)})"
            return text if before_ms is None else f"{text} before {_duration(before_ms)}"
