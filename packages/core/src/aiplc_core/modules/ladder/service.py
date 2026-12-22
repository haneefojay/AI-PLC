"""Reading and compiling a model, with the ladder engine's errors as API errors."""

from __future__ import annotations

import re
from typing import Any

from aiplc_core.kernel.errors import PayloadTooLargeError, ValidationFailedError
from aiplc_ladder import (
    CompiledLadder,
    LadderInvalidError,
    LadderModel,
    LadderTooLargeError,
    Problem,
    compile_ladder,
    parse_ladder,
)


def _location(path: str) -> list[str | int]:
    """``rungs[2].logic`` as the location of a validation detail (API conventions)."""
    parts = re.findall(r"[^.\[\]]+", path)
    return ["ladder", *(int(part) if part.isdigit() else part for part in parts)]


def problem_details(problems: list[Problem]) -> list[dict[str, Any]]:
    return [
        {
            "location": _location(problem.path),
            "message": problem.message,
            "type": problem.code,
            "rung": problem.rung,
            "path": problem.path,
        }
        for problem in problems
    ]


def _refused(error: LadderInvalidError) -> ValidationFailedError:
    count = len(error.problems)
    return ValidationFailedError(
        "The ladder has a problem." if count == 1 else f"The ladder has {count} problems.",
        details=problem_details(error.problems),
    )


def read_model(document: object) -> LadderModel:
    """The model in a request body: its size and depth first, then its shape."""
    if isinstance(document, LadderModel):
        return document
    try:
        return parse_ladder(document)
    except LadderTooLargeError as error:
        raise PayloadTooLargeError(str(error)) from None
    except LadderInvalidError as error:
        raise _refused(error) from None


def compile_model(model: LadderModel) -> CompiledLadder:
    """The model's ST and source map; a model with problems is refused (422)."""
    try:
        return compile_ladder(model)
    except LadderInvalidError as error:
        raise _refused(error) from None
