"""Read a Structured Text program: its POUs, declarations with their comments, and bodies.

The reader understands declarations and leaves the logic as text. It refuses what the PLCopen XML
could not carry without changing the program (``export.md`` section 5) and reports every reason, not
only the first.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass, field, replace
from itertools import pairwise
from typing import Literal

from aiplc_ladder.export.tokens import Kind, Refusal, RefusalCode, Token, scan

_NUMBERS = ("SINT", "INT", "DINT", "LINT", "USINT", "UINT", "UDINT", "ULINT", "REAL", "LREAL")
_BITS = ("BOOL", "BYTE", "WORD", "DWORD", "LWORD")
ELEMENTARY = frozenset([*_BITS, *_NUMBERS, "TIME", "DATE", "DT", "TOD", "STRING", "WSTRING"])
#: Long names of two elementary types.
TYPE_ALIASES = {"DATE_AND_TIME": "DT", "TIME_OF_DAY": "TOD"}
STANDARD_BLOCKS = frozenset(
    ["TON", "TOF", "TP", "CTU", "CTD", "CTUD", "R_TRIG", "F_TRIG", "SR", "RS"]
)

PouType = Literal["program", "functionBlock", "function"]
SectionKind = Literal["local", "temp", "input", "output", "in_out"]
POUS: dict[str, PouType] = {
    "PROGRAM": "program",
    "FUNCTION_BLOCK": "functionBlock",
    "FUNCTION": "function",
}
SECTIONS: dict[str, SectionKind] = {
    "VAR": "local",
    "VAR_TEMP": "temp",
    "VAR_INPUT": "input",
    "VAR_OUTPUT": "output",
    "VAR_IN_OUT": "in_out",
}
QUALIFIERS = ("CONSTANT", "RETAIN", "NON_RETAIN", "PERSISTENT")
_GLOBAL = frozenset({"VAR_GLOBAL", "VAR_EXTERNAL", "VAR_ACCESS", "VAR_CONFIG"})
#: Words that open or close a part of a program and so can never stand in a body.
_STRUCTURE = frozenset(
    [*POUS, *SECTIONS, *_GLOBAL, "VAR_INST", "END_VAR", "TYPE", "END_TYPE", "CONFIGURATION"]
    + [f"END_{word}" for word in [*POUS, "CONFIGURATION"]]
    + ["ACTION", "END_ACTION", "METHOD", "END_METHOD", "CLASS", "INTERFACE", "NAMESPACE"]
)
_ADDRESS = re.compile(r"%([IQ])([XBWDL]?)(\d+(?:\.\d+)*)$", re.IGNORECASE)

MAX_ARRAY_DEPTH = 8


@dataclass(frozen=True)
class ElementaryType:
    name: str
    #: The length of a STRING or WSTRING, when it is given.
    length: str | None = None


@dataclass(frozen=True)
class DerivedType:
    """A function block, by name."""

    name: str


@dataclass(frozen=True)
class ArrayType:
    dimensions: tuple[tuple[str, str], ...]
    base: DataType


type DataType = ElementaryType | DerivedType | ArrayType


@dataclass(frozen=True)
class Variable:
    name: str
    type: DataType
    line: int
    #: Normalised (``%IX0.0``), or ``None`` when the variable has no address.
    address: str | None = None
    initial: str | None = None
    #: The source comments of the declaration, without their marks.
    comments: tuple[str, ...] = ()


@dataclass(frozen=True)
class Section:
    kind: SectionKind
    qualifiers: tuple[str, ...]
    variables: tuple[Variable, ...]


@dataclass(frozen=True)
class Pou:
    type: PouType
    name: str
    return_type: DataType | None
    sections: tuple[Section, ...]
    #: Comments that stand before the POU or between its sections, as written.
    preamble: tuple[str, ...]
    #: The logic, exactly as written (only blank lines around it are cut off).
    body: str

    def variables(self) -> Iterator[Variable]:
        for section in self.sections:
            yield from section.variables


@dataclass(frozen=True)
class SourceProgram:
    pous: tuple[Pou, ...]
    #: The ``CONFIGURATION`` text, or an empty string.
    configuration: str
    #: ``(name, interval)`` of every task; the interval is ``None`` for a task without one.
    tasks: tuple[tuple[str, str | None], ...]


class ExportRefusedError(ValueError):
    """The program has no PLCopen XML export. ``refusals`` holds every reason found."""

    def __init__(self, refusals: tuple[Refusal, ...]) -> None:
        super().__init__("; ".join(refusal.message for refusal in refusals))
        self.refusals = refusals


def normal_address(text: str) -> str | None:
    """``%i0.0`` as ``%IX0.0``; ``None`` when it is not a plain input or output address."""
    match = _ADDRESS.match(text)
    if match is None:
        return None
    area, size, numbers = match.group(1).upper(), match.group(2).upper() or "X", match.group(3)
    parts = [str(int(number)) for number in numbers.split(".")]
    if size == "X" and len(parts) == 1:
        parts.append("0")
    return f"%{area}{size}{'.'.join(parts)}"


def plain_comment(text: str) -> str:
    """A comment's words on one line, without ``(* *)`` or ``//``."""
    inner = text[2:] if text.startswith("//") else text[2:-2]
    return " ".join(inner.split())


class _UnreadableError(Exception):
    def __init__(self, message: str, line: int | None) -> None:
        super().__init__(message)
        self.refusal = Refusal(RefusalCode.UNREADABLE, message, line)


@dataclass
class _Reader:
    text: str
    tokens: tuple[Token, ...]
    refusals: list[Refusal] = field(default_factory=list[Refusal])
    position: int = 0
    blocks: frozenset[str] = STANDARD_BLOCKS
    tasks: list[tuple[str, str | None]] = field(default_factory=list[tuple[str, str | None]])
    instances: list[str] = field(default_factory=list[str])

    # --- tokens -------------------------------------------------------------------------------

    def refuse(self, code: RefusalCode, message: str, line: int | None) -> None:
        self.refusals.append(Refusal(code, message, line))

    def peek(self) -> Token | None:
        return self.tokens[self.position] if self.position < len(self.tokens) else None

    def take(self, expected: str = "more text") -> Token:
        token = self.peek()
        if token is None:
            last = self.tokens[-1].line if self.tokens else None
            raise _UnreadableError(f"The program ends where {expected} should follow.", last)
        self.position += 1
        return token

    def comments(self) -> list[Token]:
        found: list[Token] = []
        while (token := self.peek()) is not None and token.kind is Kind.COMMENT:
            found.append(self.take())
        return found

    def name(self, what: str) -> Token:
        self.comments()
        token = self.take(what)
        if token.kind is not Kind.WORD:
            raise _UnreadableError(f"Expected {what}, found {token.text!r}.", token.line)
        return token

    # --- program ------------------------------------------------------------------------------

    def read(self) -> SourceProgram:
        words = [t for t in self.tokens if t.kind is not Kind.COMMENT]
        self.blocks |= {
            after.key
            for word, after in pairwise(words)
            if word.key == "FUNCTION_BLOCK" and after.kind is Kind.WORD
        }
        pous: list[Pou] = []
        configuration = ""
        preamble: list[str] = []
        while (token := self.peek()) is not None:
            if token.kind is Kind.COMMENT:
                preamble.append(self.take().text)
            elif token.key in POUS:
                pous.append(self.pou(preamble))
                preamble = []
            elif token.key == "CONFIGURATION":
                configuration += self.configuration()
            elif token.key in _GLOBAL:
                self.refuse_globals(token)
                self.skip_past("END_VAR")
            elif token.key == "TYPE":
                message = "The program declares its own data types (TYPE)."
                self.refuse(RefusalCode.UNSUPPORTED_DECLARATION, message, token.line)
                self.skip_past("END_TYPE")
            else:
                message = f"{token.text!r} stands outside a program, function or function block."
                raise _UnreadableError(message, token.line)
        if not any(pou.type == "program" for pou in pous):
            raise _UnreadableError("There is no PROGRAM.", None)
        if preamble:
            pous[-1] = replace(pous[-1], preamble=(*pous[-1].preamble, *preamble))
        self.check_addresses(pous)
        return SourceProgram(tuple(pous), configuration, tuple(self.tasks))

    def skip_past(self, end: str) -> None:
        while self.take(end).key != end:
            pass

    def refuse_globals(self, token: Token) -> None:
        message = f"The program uses {token.key}."
        self.refuse(RefusalCode.GLOBAL_VARIABLES, message, token.line)

    def configuration(self) -> str:
        """Skip ``CONFIGURATION … END_CONFIGURATION``, noting its tasks and program instances."""
        start = self.take()
        before: Token | None = None
        while True:
            token = self.take("END_CONFIGURATION")
            if token.kind is Kind.COMMENT:
                continue
            if token.key == "END_CONFIGURATION":
                return self.text[start.start : token.end]
            if token.key in _GLOBAL:
                self.refuse_globals(token)
            elif token.kind is Kind.ADDRESS:
                self.refuse_address(token)
            elif before is not None and before.key == "TASK":
                self.tasks.append((token.text, None))
            elif token.key == "INTERVAL" and self.tasks:
                self.tasks[-1] = (self.tasks[-1][0], self.interval())
            elif before is not None and before.key == "PROGRAM":
                self.instances.append(self.instance_type())
            before = token

    def interval(self) -> str | None:
        """The literal after ``INTERVAL :=``."""
        after = self.tokens[self.position : self.position + 2]
        if len(after) == 2 and after[0].text == ":=" and after[1].kind is Kind.LITERAL:
            return after[1].text
        return None

    def instance_type(self) -> str:
        """The program behind ``PROGRAM name [WITH task] : type``."""
        for index in range(self.position, len(self.tokens) - 1):
            if self.tokens[index].text == ":":
                return self.tokens[index + 1].key
            if self.tokens[index].text == ";":
                break
        return ""

    def refuse_address(self, token: Token) -> None:
        message = f"The logic uses the address {token.text} directly."
        self.refuse(RefusalCode.DIRECT_ADDRESS, message, token.line)

    # --- POUs ---------------------------------------------------------------------------------

    def pou(self, before: list[str]) -> Pou:
        keyword = self.take()
        name = self.name("a name")
        return_type: DataType | None = None
        end = name.end
        if keyword.key == "FUNCTION":
            colon = self.take("the return type")
            if colon.text != ":":
                raise _UnreadableError(f"Expected ':', found {colon.text!r}.", colon.line)
            return_type = self.data_type()
            end = self.tokens[self.position - 1].end
        preamble = [*before]
        sections: list[Section] = []
        while True:
            mark = self.position
            between = self.comments()
            token = self.peek()
            if token is None or not (token.key in SECTIONS or token.key in _GLOBAL):
                self.position = mark
                break
            preamble += [comment.text for comment in between]
            if token.key in _GLOBAL:
                self.refuse_globals(token)
                self.skip_past("END_VAR")
            else:
                sections.append(self.section(preamble))
            end = self.tokens[self.position - 1].end
        return Pou(
            type=POUS[keyword.key],
            name=name.text,
            return_type=return_type,
            sections=tuple(sections),
            preamble=tuple(preamble),
            body=self.body(keyword, end),
        )

    def body(self, keyword: Token, start: int) -> str:
        closing = f"END_{keyword.key}"
        while True:
            token = self.take(closing)
            if token.key == closing:
                break
            if token.kind is Kind.ADDRESS:
                self.refuse_address(token)
            elif token.kind is Kind.WORD and token.key in _STRUCTURE:
                message = f"{token.text} stands inside {keyword.key}, where logic belongs."
                raise _UnreadableError(message, token.line)
        lines = self.text[start : token.start].rstrip().split("\n")
        while lines and not lines[0].strip():
            lines.pop(0)
        return "\n".join(lines)

    # --- declarations -------------------------------------------------------------------------

    def section(self, preamble: list[str]) -> Section:
        keyword = self.take()
        qualifiers: list[str] = []
        waiting = self.comments()
        while (token := self.peek()) is not None and token.key in QUALIFIERS:
            qualifiers.append(self.take().key)
            waiting += self.comments()
        variables: list[Variable] = []
        last_line = -1
        while True:
            for comment in self.comments():
                if variables and comment.line == last_line:
                    self.add_comment(variables, comment)
                else:
                    waiting.append(comment)
            token = self.take("END_VAR")
            if token.key == "END_VAR":
                break
            self.position -= 1
            declared = self.declaration([plain_comment(c.text) for c in waiting])
            variables += declared
            waiting = []
            last_line = self.tokens[self.position - 1].line
        for comment in waiting:
            if variables:
                self.add_comment(variables, comment)
            else:
                preamble.append(comment.text)
        return Section(SECTIONS[keyword.key], tuple(qualifiers), tuple(variables))

    @staticmethod
    def add_comment(variables: list[Variable], comment: Token) -> None:
        last = variables[-1]
        variables[-1] = replace(last, comments=(*last.comments, plain_comment(comment.text)))

    def declaration(self, before: list[str]) -> list[Variable]:
        """``a, b AT %IX0.0 : TYPE := value;``"""
        first = self.position
        names = [self.name("a variable name")]
        address: str | None = None
        while True:
            self.comments()
            token = self.take("':'")
            if token.text == ",":
                names.append(self.name("a variable name"))
            elif token.key == "AT":
                self.comments()
                address = self.located(names[0], self.take("an address"))
            elif token.text == ":":
                break
            else:
                raise _UnreadableError(f"Expected ':', found {token.text!r}.", token.line)
        kind = self.data_type()
        initial = self.initial(names[0], kind)
        if address is not None and not (isinstance(kind, ElementaryType) and kind.length is None):
            message = f"{names[0].text} is an array, a block or a sized string at an address."
            self.refuse(RefusalCode.UNSUPPORTED_DECLARATION, message, names[0].line)
        inside = [t for t in self.tokens[first : self.position] if t.kind is Kind.COMMENT]
        comments = (*before, *(plain_comment(comment.text) for comment in inside))
        return [
            Variable(name.text, kind, name.line, address, initial, comments if index == 0 else ())
            for index, name in enumerate(names)
        ]

    def located(self, name: Token, token: Token) -> str | None:
        if token.kind is not Kind.ADDRESS:
            raise _UnreadableError(f"Expected an address, found {token.text!r}.", token.line)
        address = normal_address(token.text)
        if address is None:
            message = f"{name.text} is at {token.text}, which is not a plain input or output."
            self.refuse(RefusalCode.MEMORY_ADDRESS, message, token.line)
        return address

    def data_type(self, depth: int = 0) -> DataType:
        self.comments()
        token = self.take("a type")
        name = TYPE_ALIASES.get(token.key, token.key)
        if name == "ARRAY":
            return self.array(token, depth)
        if name in ELEMENTARY:
            return ElementaryType(name, self.length() if name.endswith("STRING") else None)
        if token.kind is not Kind.WORD:
            raise _UnreadableError(f"Expected a type, found {token.text!r}.", token.line)
        if name not in self.blocks:
            message = f"The type {token.text} is not one that the export can write."
            self.refuse(RefusalCode.UNSUPPORTED_DECLARATION, message, token.line)
        return DerivedType(token.text)

    def length(self) -> str | None:
        token = self.peek()
        if token is None or token.text not in "[(":
            return None
        self.take()
        value, close = self.take("a length"), self.take("the end of the length")
        if close.text != {"[": "]", "(": ")"}[token.text] or value.kind is Kind.COMMENT:
            raise _UnreadableError("A string's length is not one number or name.", token.line)
        return value.text

    def array(self, keyword: Token, depth: int) -> ArrayType:
        if depth == MAX_ARRAY_DEPTH:
            raise _UnreadableError("Arrays are nested too deeply.", keyword.line)
        if self.take("'['").text != "[":
            raise _UnreadableError("Expected '[' after ARRAY.", keyword.line)
        dimensions: list[tuple[str, str]] = []
        lower: str | None = None
        bound = ""
        while True:
            token = self.take("']'")
            if token.text == "..":
                lower, bound = bound, ""
            elif token.text in ("]", ","):
                if not lower or not bound:
                    raise _UnreadableError("An array has no lower or upper bound.", keyword.line)
                dimensions.append((lower, bound))
                lower, bound = None, ""
                if token.text == "]":
                    break
            elif token.kind in (Kind.WORD, Kind.LITERAL) or token.text == "-":
                bound += token.text
            else:
                message = f"An array bound holds {token.text!r}, not one number or name."
                raise _UnreadableError(message, token.line)
        if self.name("OF").key != "OF":
            raise _UnreadableError("Expected OF in an array type.", keyword.line)
        return ArrayType(tuple(dimensions), self.data_type(depth + 1))

    def initial(self, name: Token, kind: DataType) -> str | None:
        """The text after ``:=`` up to the ``;``, without comments."""
        self.comments()
        token = self.take("';'")
        if token.text == ";":
            return None
        if token.text in ("(", "R_EDGE", "F_EDGE"):
            message = f"The declaration of {name.text} has a part that the export cannot write."
            self.refuse(RefusalCode.UNSUPPORTED_DECLARATION, message, token.line)
            self.skip_past(";")
            return None
        if token.text != ":=":
            raise _UnreadableError(f"Expected ';', found {token.text!r}.", token.line)
        value: list[Token] = []
        while (token := self.take("';'")).text != ";":
            if token.kind is Kind.WORD and token.key in _STRUCTURE:
                raise _UnreadableError(f"Expected ';', found {token.text!r}.", token.line)
            if token.kind is Kind.ADDRESS:
                self.refuse_address(token)
            if token.kind is not Kind.COMMENT:
                value.append(token)
        if not value:
            raise _UnreadableError(f"{name.text} has no value after ':='.", name.line)
        if not isinstance(kind, ElementaryType) or any(t.text in ("[", ":=") for t in value):
            message = f"{name.text} has an initial value for an array, a structure or a block."
            self.refuse(RefusalCode.UNSUPPORTED_INITIAL_VALUE, message, name.line)
        text = value[0].text
        for before, after in pairwise(value):
            text += f"{' ' if after.start > before.end else ''}{after.text}"
        return text

    # --- addresses ----------------------------------------------------------------------------

    def check_addresses(self, pous: list[Pou]) -> None:
        """Without addresses, two variables at one address would no longer be one value."""
        owners: dict[str, str] = {}
        for pou in pous:
            for variable in pou.variables():
                if variable.address is None:
                    continue
                if variable.address in owners:
                    message = (
                        f"{owners[variable.address]} and {variable.name} are both at "
                        f"{variable.address}."
                    )
                elif pou.type == "functionBlock":
                    message = (
                        f"{variable.name} has an address inside the function block {pou.name}, so "
                        "all its instances use it."
                    )
                elif self.instances.count(pou.name.upper()) > 1:
                    message = (
                        f"{pou.name} runs more than once, and every instance uses {variable.name}."
                    )
                else:
                    owners[variable.address] = variable.name
                    continue
                self.refuse(RefusalCode.SHARED_ADDRESS, message, variable.line)


def read_program(source: str) -> SourceProgram:
    """The parts of ``source``. Raises :class:`ExportRefusedError` with every reason found."""
    scanned = scan(source)
    refusals = list(scanned.refusals)
    program: SourceProgram | None = None
    # A text that could not be split into tokens to its end would only give misleading reasons.
    stopped = {RefusalCode.CHARACTERS, RefusalCode.UNREADABLE, RefusalCode.UNSUPPORTED_COMMENT}
    if not any(refusal.code in stopped for refusal in refusals):
        reader = _Reader(scanned.text, scanned.tokens)
        try:
            program = reader.read()
        except _UnreadableError as unreadable:
            reader.refusals.append(unreadable.refusal)
        refusals += reader.refusals
    if program is None or refusals:
        raise ExportRefusedError(tuple(dict.fromkeys(refusals)))
    return program
