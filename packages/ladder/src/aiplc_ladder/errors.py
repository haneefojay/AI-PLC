"""Ladder problems and errors."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Problem:
    """One thing that is wrong with a model (``ladder-model.md`` section 3)."""

    code: str
    message: str
    path: str
    rung: str | None = None


class LadderError(Exception):
    """Base class of the ladder engine's errors."""


class LadderTooLargeError(LadderError):
    """The document is too large or nested too deeply to be read."""


class LadderInvalidError(LadderError):
    """The model has problems, so it is not compiled."""

    def __init__(self, problems: list[Problem]) -> None:
        self.problems = problems
        super().__init__(f"The ladder model has {len(problems)} problem(s).")
