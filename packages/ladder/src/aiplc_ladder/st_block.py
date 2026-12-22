"""Parse, bound and write ST blocks (``ladder-model.md`` section 3).

An ST block is a list of integer assignments and nothing else. It is parsed here, and the compiler
writes it back from the parsed form, so nothing that was not checked can reach the ST.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass
from typing import Literal

MAX_STATEMENTS = 16
MAX_NESTING = 16
MAX_OPERATORS = 64
DINT_MAX = 2**31 - 1
INT_RANGE = (-32_768, 32_767)
_DINT_RANGE = (-DINT_MAX, DINT_MAX)

FUNCTIONS = {"ABS": 1, "MIN": 2, "MAX": 2, "LIMIT": 3}
_FORBIDDEN_WORDS = {
    *("IF", "THEN", "ELSIF", "ELSE", "END_IF", "CASE", "OF", "END_CASE", "FOR", "TO", "BY", "DO"),
    *("END_FOR", "WHILE", "END_WHILE", "REPEAT", "UNTIL", "END_REPEAT", "EXIT", "CONTINUE"),
    *("RETURN", "TRUE", "FALSE", "AND", "OR", "XOR", "NOT"),
}
_TOKEN = re.compile(
    r"""(?P<space>[ \t\r\n]+)
      | (?P<number>[0-9]{1,10}(?![A-Za-z0-9_.\#]))
      | (?P<name>[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?)
      | (?P<assign>:=)
      | (?P<symbol>[-+*/();,:])""",
    re.VERBOSE | re.ASCII,
)

type Range = tuple[int, int]


class StBlockError(ValueError):
    """The block breaks a rule; ``code`` is the problem code of the specification."""

    def __init__(self, code: str, message: str) -> None:
        self.code = code
        super().__init__(message)


@dataclass(frozen=True)
class Number:
    value: int


@dataclass(frozen=True)
class Ref:
    name: str


@dataclass(frozen=True)
class Negate:
    operand: Expression


@dataclass(frozen=True)
class Binary:
    op: Literal["+", "-", "*", "/", "MOD"]
    left: Expression
    right: Expression


@dataclass(frozen=True)
class Call:
    function: str
    arguments: tuple[Expression, ...]


type Expression = Number | Ref | Negate | Binary | Call


@dataclass(frozen=True)
class Assignment:
    target: str
    value: Expression


# --- Parsing ------------------------------------------------------------------------------------


def _tokens(text: str) -> list[tuple[str, str]]:
    if "(*" in text or "*)" in text or "//" in text or "/*" in text or "{" in text or "}" in text:
        raise StBlockError(
            "st_not_allowed", "Comments and pragmas are not allowed; use the rung's comment."
        )
    found: list[tuple[str, str]] = []
    position = 0
    while position < len(text):
        match = _TOKEN.match(text, position)
        if match is None:
            raise StBlockError(
                "st_syntax", f"Unexpected text at {text[position : position + 12]!r}."
            )
        if match.lastgroup and match.lastgroup != "space":
            found.append((match.lastgroup, match.group()))
        position = match.end()
    return found


class _Parser:
    def __init__(self, text: str) -> None:
        self._tokens = _tokens(text)
        self._at = 0
        self._nesting = 0
        self._operators = 0

    def _peek(self) -> str:
        return self._tokens[self._at][1] if self._at < len(self._tokens) else ""

    def _next(self) -> tuple[str, str]:
        if self._at >= len(self._tokens):
            raise StBlockError("st_syntax", "The last assignment is not finished; end it with ';'.")
        self._at += 1
        return self._tokens[self._at - 1]

    def _expect(self, text: str) -> None:
        found = self._next()[1]
        if found != text:
            raise StBlockError("st_syntax", f"Expected {text!r} but found {found!r}.")

    @staticmethod
    def _allowed(word: str) -> str:
        if word.upper() in _FORBIDDEN_WORDS:
            raise StBlockError(
                "st_not_allowed",
                f"{word.upper()} is not allowed in an ST block. Put decisions on a rung.",
            )
        return word

    def parse(self) -> list[Assignment]:
        found: list[Assignment] = []
        while self._at < len(self._tokens):
            kind, target = self._next()
            if kind != "name":
                raise StBlockError("st_syntax", f"Expected a tag name but found {target!r}.")
            self._allowed(target)
            if self._peek() == "(":
                raise StBlockError("st_not_allowed", f"{target} cannot be called in an ST block.")
            if "." in target:
                raise StBlockError("st_syntax", f"{target} cannot be assigned.")
            self._expect(":=")
            self._operators = 0
            value = self._sum()
            self._expect(";")
            found.append(Assignment(target, value))
        if not found:
            raise StBlockError("st_syntax", "The ST block is empty.")
        if len(found) > MAX_STATEMENTS:
            raise StBlockError("st_syntax", f"Use at most {MAX_STATEMENTS} assignments.")
        return found

    def _operator(self) -> None:
        self._next()
        self._operators += 1
        if self._operators > MAX_OPERATORS:
            raise StBlockError("st_syntax", f"Use at most {MAX_OPERATORS} operators.")

    def _sum(self) -> Expression:
        self._nesting += 1
        if self._nesting > MAX_NESTING:
            raise StBlockError("st_syntax", "The expression is nested too deeply.")
        left = self._product()
        while (op := self._peek()) in ("+", "-"):
            self._operator()
            left = Binary("+" if op == "+" else "-", left, self._product())
        self._nesting -= 1
        return left

    def _product(self) -> Expression:
        left = self._unary()
        while (op := self._peek().upper()) in ("*", "/", "MOD"):
            self._operator()
            right = self._unary()
            left = Binary("*" if op == "*" else "/" if op == "/" else "MOD", left, right)
        return left

    def _unary(self) -> Expression:
        negative = False
        while self._peek() == "-":
            self._next()
            negative = not negative
        value = self._primary()
        if not negative:
            return value
        return Number(-value.value) if isinstance(value, Number) else Negate(value)

    def _primary(self) -> Expression:
        kind, text = self._next()
        if text == "(":
            inner = self._sum()
            self._expect(")")
            return inner
        if kind == "number":
            value = int(text)
            if value > DINT_MAX:
                raise StBlockError("st_overflow", f"{text} is too large.")
            return Number(value)
        if kind != "name" or text.upper() == "MOD":
            raise StBlockError("st_syntax", f"Expected a value but found {text!r}.")
        self._allowed(text)
        if self._peek() != "(":
            return Ref(text)
        function = text.upper()
        if function not in FUNCTIONS:
            raise StBlockError(
                "st_not_allowed", f"{text} is not allowed; use ABS, MIN, MAX or LIMIT."
            )
        self._next()
        arguments = [self._sum()]
        while self._peek() == ",":
            self._next()
            arguments.append(self._sum())
        self._expect(")")
        if len(arguments) != FUNCTIONS[function]:
            raise StBlockError("st_syntax", f"{function} takes {FUNCTIONS[function]} argument(s).")
        return Call(function, tuple(arguments))


def parse(text: str) -> list[Assignment]:
    """Parse an ST block, or raise :class:`StBlockError` for the first rule it breaks."""
    return _Parser(text).parse()


def references(expression: Expression) -> Iterator[str]:
    match expression:
        case Ref(name):
            yield name
        case Negate(operand):
            yield from references(operand)
        case Binary(_, left, right):
            yield from references(left)
            yield from references(right)
        case Call(_, arguments):
            for argument in arguments:
                yield from references(argument)
        case Number():
            pass


# --- Arithmetic (truncating division, as the compiler does) -------------------------------------


def divide(left: int, right: int) -> int:
    quotient = abs(left) // abs(right)
    return quotient if (left < 0) == (right < 0) else -quotient


def remainder(left: int, right: int) -> int:
    return left - right * divide(left, right)


def evaluate(expression: Expression, read: Callable[[str], int]) -> int:
    """The value of a checked expression."""
    match expression:
        case Number(value):
            return value
        case Ref(name):
            return read(name)
        case Negate(operand):
            return -evaluate(operand, read)
        case Binary(op, left, right):
            a, b = evaluate(left, read), evaluate(right, read)
            return {
                "+": lambda: a + b,
                "-": lambda: a - b,
                "*": lambda: a * b,
                "/": lambda: divide(a, b),
                "MOD": lambda: remainder(a, b),
            }[op]()
        case Call(function, arguments):
            values = [evaluate(argument, read) for argument in arguments]
            match function:
                case "ABS":
                    return abs(values[0])
                case "MIN":
                    return min(values)
                case "MAX":
                    return max(values)
                case _:
                    return min(max(values[1], values[0]), values[2])


# --- Range analysis -----------------------------------------------------------------------------


def _constant(expression: Expression, what: str, code: str) -> int:
    if not isinstance(expression, Number):
        raise StBlockError(code, f"{what} must be a number.")
    return expression.value


def _within_dint(found: Range) -> Range:
    if found[0] < _DINT_RANGE[0] or found[1] > _DINT_RANGE[1]:
        raise StBlockError("st_overflow", "An intermediate result can leave the 32-bit range.")
    return found


def _binary_range(expression: Binary, ranges: Mapping[str, Range]) -> Range:
    low, high = value_range(expression.left, ranges)
    if expression.op in ("/", "MOD"):
        divisor = _constant(expression.right, "A divisor", "st_divisor")
        if divisor == 0:
            raise StBlockError("st_divisor", "A divisor cannot be 0.")
        if expression.op == "/":
            ends = (divide(low, divisor), divide(high, divisor))
            return min(ends), max(ends)
        limit = abs(divisor) - 1
        return (max(low, -limit) if low < 0 else 0), (min(high, limit) if high > 0 else 0)
    other_low, other_high = value_range(expression.right, ranges)
    if expression.op == "+":
        return low + other_low, high + other_high
    if expression.op == "-":
        return low - other_high, high - other_low
    corners = [a * b for a in (low, high) for b in (other_low, other_high)]
    return min(corners), max(corners)


def _call_range(expression: Call, ranges: Mapping[str, Range]) -> Range:
    arguments = expression.arguments
    if expression.function == "ABS":
        low, high = value_range(arguments[0], ranges)
        return (0 if low <= 0 <= high else min(abs(low), abs(high))), max(abs(low), abs(high))
    if expression.function == "LIMIT":
        least = _constant(arguments[0], "The low limit", "st_syntax")
        most = _constant(arguments[2], "The high limit", "st_syntax")
        if least > most:
            raise StBlockError("st_syntax", "The low limit is above the high limit.")
        low, high = value_range(arguments[1], ranges)
        return min(max(low, least), most), min(max(high, least), most)
    first, second = value_range(arguments[0], ranges), value_range(arguments[1], ranges)
    choose = min if expression.function == "MIN" else max
    return choose(first[0], second[0]), choose(first[1], second[1])


def value_range(expression: Expression, ranges: Mapping[str, Range]) -> Range:
    """The lowest and highest value of an expression; refuses one that can overflow."""
    match expression:
        case Number(value):
            return value, value
        case Ref(name):
            return ranges.get(name, INT_RANGE)
        case Negate(operand):
            low, high = value_range(operand, ranges)
            return _within_dint((-high, -low))
        case Binary():
            return _within_dint(_binary_range(expression, ranges))
        case Call():
            return _call_range(expression, ranges)


# --- Writing ------------------------------------------------------------------------------------

_PRECEDENCE = {"+": 1, "-": 1, "*": 2, "/": 2, "MOD": 2}


def render(expression: Expression, parent: int = 0, *, right: bool = False) -> str:
    """The expression as ST, with only the parentheses it needs."""
    match expression:
        case Number(value):
            return str(value) if value >= 0 else f"({value})"
        case Ref(name):
            return name
        case Negate(operand):
            return f"(-{render(operand, 3)})"
        case Call(function, arguments):
            return f"{function}({', '.join(_argument(a) for a in arguments)})"
        case Binary(op, left, other):
            level = _PRECEDENCE[op]
            text = f"{render(left, level)} {op} {render(other, level, right=True)}"
            return f"({text})" if level < parent or (right and level == parent) else text


def _argument(expression: Expression) -> str:
    return str(expression.value) if isinstance(expression, Number) else render(expression)


def render_assignment(assignment: Assignment) -> str:
    value = assignment.value
    text = str(value.value) if isinstance(value, Number) else render(value)
    return f"{assignment.target} := {text};"
