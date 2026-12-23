"""The comment at the top of every exported file (``export.md`` sections 2 to 4).

The caller says what was verified; this module lays it out. All of it may hold user text, so every
line goes through :func:`aiplc_ladder.compiler.comment_text` and cannot end the comment.
"""

from __future__ import annotations

import textwrap
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Literal

from aiplc_ladder.compiler import comment_text

WIDTH = 96


@dataclass(frozen=True)
class ExportHeader:
    """What a file says about its program. Dates and names come from the caller, never a clock."""

    #: The project and version, for example ``Tank line, version 3``.
    title: str
    draft_label: str
    #: One sentence with the result.
    summary: str
    #: Only a program that passed may call its addresses verified.
    result: Literal["passed", "failed", "not_verified"]
    written_as: Literal["st", "ladder"]
    #: ``(label, value)`` lines: plant, run, versions, hash.
    facts: tuple[tuple[str, str], ...] = ()


@dataclass(frozen=True)
class IoMeaning:
    """What an I/O point is, from the plant the program ran on."""

    description: str
    contact: Literal["normally_open", "normally_closed"] | None = None
    #: For example ``0..10000 = 0..100 %``.
    scaling: str | None = None
    estop: bool = False

    def text(self) -> str:
        parts = [self.description]
        if self.contact == "normally_open":
            parts.append("contact normally open: TRUE while operated")
        elif self.contact == "normally_closed":
            parts.append("contact normally closed: FALSE while operated")
        if self.scaling:
            parts.append(f"scaling {self.scaling}")
        return "; ".join(parts)


LADDER_NOTE = (
    "Written in ladder and exported as Structured Text, which is what was compiled and run. The "
    "ladder itself is not in this file. Each rung's id and comment stand above its statements."
)


def wrapped(text: str, *, first: str = "", rest: str = "") -> list[str]:
    """``text`` as comment lines of at most :data:`WIDTH` characters."""
    return textwrap.wrap(
        comment_text(text),
        WIDTH,
        initial_indent=first,
        subsequent_indent=rest,
        break_long_words=False,
        break_on_hyphens=False,
    )


def table(rows: Sequence[Sequence[str]]) -> list[str]:
    """Rows of cells in columns. A long last cell stays on its line."""
    cells = [[comment_text(cell) for cell in row] for row in rows]
    widths = [max(len(row[column]) for row in cells) for column in range(len(cells[0]))]
    return [
        "  ".join(cell.ljust(width) for cell, width in zip(row, widths, strict=True)).rstrip()
        for row in cells
    ]


def opening(header: ExportHeader) -> list[str]:
    """The lines that both formats share."""
    lines = [
        *wrapped(header.title),
        *wrapped(header.draft_label),
        "",
        *wrapped(header.summary),
        "",
    ]
    width = max((len(label) for label, _ in header.facts), default=0) + 2
    for label, value in header.facts:
        lines += wrapped(value, first=f"{comment_text(label)}:".ljust(width), rest=" " * width)
    if header.written_as == "ladder":
        lines += ["", *wrapped(LADDER_NOTE)]
    return lines


def block(lines: Iterable[str]) -> str:
    """The lines as one comment."""
    body = "\n".join(f"  {line}".rstrip() for line in lines)
    return f"(*\n{body}\n*)"
