"""The assertion language and its evaluator (docs/specs/plant-format.md §7)."""

from aiplc_simulator.assertions.evaluate import FailureWindow, Outcome, Samples, evaluate
from aiplc_simulator.assertions.language import (
    AssertionSyntaxError,
    Temporal,
    parse_assertion,
    render,
    signals_in,
)

__all__ = [
    "AssertionSyntaxError",
    "FailureWindow",
    "Outcome",
    "Samples",
    "Temporal",
    "evaluate",
    "parse_assertion",
    "render",
    "signals_in",
]
