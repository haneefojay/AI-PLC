"""Evaluate assertions on a recorded trace (``docs/specs/plant-format.md`` §7.2).

Evaluation only ever reads recorded samples, never live values, so any result can be reproduced
from the trace alone. Each result reports how many times the rule was checked and, when it
fails, the windows ``[start_ms, end_ms)`` where it failed.
"""

from __future__ import annotations

import operator
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Literal

from aiplc_simulator.assertions.language import (
    After,
    Always,
    AlwaysBefore,
    And,
    Compare,
    Const,
    Eventually,
    Expr,
    Holds,
    Never,
    Not,
    Once,
    Or,
    Signal,
    Temporal,
)

Value = bool | int | float

_COMPARE: dict[str, Callable[[float, float], bool]] = {
    "=": operator.eq,
    "<>": operator.ne,
    "<": operator.lt,
    "<=": operator.le,
    ">": operator.gt,
    ">=": operator.ge,
}


@dataclass(frozen=True)
class FailureWindow:
    start_ms: int
    end_ms: int
    message: str


@dataclass(frozen=True)
class Outcome:
    """The verdict of one assertion on one trace."""

    status: Literal["passed", "failed"]
    checks: int
    failures: tuple[FailureWindow, ...] = field(default=())


@dataclass(frozen=True)
class Samples:
    """Recorded values by signal name, all of length ``count``, one per ``step_ms``."""

    values: Mapping[str, Sequence[Value]]
    count: int
    step_ms: int

    def t(self, index: int) -> int:
        return index * self.step_ms


def series(expr: Expr, samples: Samples) -> list[float]:
    """The numeric value of ``expr`` at every sample (booleans as 0 and 1)."""
    match expr:
        case Signal(name):
            return [float(value) for value in samples.values[name]]
        case Const(value):
            return [float(value)] * samples.count
        case Compare() | Not() | And() | Or():
            return [1.0 if value else 0.0 for value in truth(expr, samples)]


def truth(expr: Expr, samples: Samples) -> list[bool]:
    """Whether ``expr`` holds at every sample (a number holds when it is not zero)."""
    match expr:
        case Signal() | Const():
            return [value != 0.0 for value in series(expr, samples)]
        case Not(operand):
            return [not value for value in truth(operand, samples)]
        case And(operands):
            columns = [truth(operand, samples) for operand in operands]
            return [all(row) for row in zip(*columns, strict=True)]
        case Or(operands):
            columns = [truth(operand, samples) for operand in operands]
            return [any(row) for row in zip(*columns, strict=True)]
        case Compare(op, left, right):
            compare = _COMPARE[op]
            return [
                compare(a, b)
                for a, b in zip(series(left, samples), series(right, samples), strict=True)
            ]


def _runs(flags: Sequence[bool], start: int = 0, stop: int | None = None) -> list[tuple[int, int]]:
    """Maximal runs ``[first, last]`` of true flags within ``[start, stop)``."""
    stop = len(flags) if stop is None else stop
    runs: list[tuple[int, int]] = []
    first: int | None = None
    for index in range(start, stop):
        if flags[index] and first is None:
            first = index
        elif not flags[index] and first is not None:
            runs.append((first, index - 1))
            first = None
    if first is not None:
        runs.append((first, stop - 1))
    return runs


def rising_edges(flags: Sequence[bool]) -> list[int]:
    """Indices where ``flags`` becomes true; true at index 0 counts as an edge."""
    return [i for i, value in enumerate(flags) if value and (i == 0 or not flags[i - 1])]


def _window(samples: Samples, first: int, last: int, message: str) -> FailureWindow:
    return FailureWindow(samples.t(first), samples.t(last) + samples.step_ms, message)


def _always(holds: Sequence[bool], samples: Samples, stop: int | None, message: str) -> Outcome:
    violations = [not value for value in holds]
    failures = tuple(
        _window(samples, first, last, message) for first, last in _runs(violations, stop=stop)
    )
    return Outcome("failed" if failures else "passed", 1, failures)


def _ceil_steps(ms: int, step_ms: int) -> int:
    return -(-ms // step_ms)


def evaluate(assertion: Temporal, samples: Samples) -> Outcome:
    """Judge one assertion on ``samples``."""
    if samples.count == 0:
        return Outcome("failed", 0, (FailureWindow(0, 0, "the trace is empty"),))
    match assertion:
        case Always(condition):
            return _always(truth(condition, samples), samples, None, "the condition was false")
        case Never(condition):
            holds = [not value for value in truth(condition, samples)]
            return _always(holds, samples, None, "the condition was true")
        case AlwaysBefore(condition, before_ms):
            stop = (
                samples.count
                if before_ms is None
                else min(samples.count, _ceil_steps(before_ms, samples.step_ms))
            )
            return _always(truth(condition, samples), samples, stop, "the condition was false")
        case Eventually(condition, within_ms, trigger):
            return _eventually(condition, within_ms, trigger, samples)
        case After(trigger, within_ms, condition, until):
            return _after(trigger, within_ms, condition, until, samples)
        case Once(trigger, within_ms, condition, until):
            return _once(trigger, within_ms, condition, until, samples)
        case Holds(condition, for_ms, trigger, until):
            return _holds(condition, for_ms, trigger, until, samples)


def _eventually(condition: Expr, within_ms: int, trigger: Expr | None, samples: Samples) -> Outcome:
    holds = truth(condition, samples)
    edges = [0] if trigger is None else rising_edges(truth(trigger, samples))
    span = within_ms // samples.step_ms  # samples with t <= t_edge + D
    last_index = samples.count - 1
    failures: list[FailureWindow] = []
    for edge in edges:
        deadline = edge + span
        if any(holds[edge : min(deadline, last_index) + 1]):
            continue
        if deadline > last_index:
            failures.append(
                _window(samples, edge, last_index, "the trace ended before the deadline")
            )
        else:
            failures.append(
                _window(samples, edge, deadline, f"did not happen within {within_ms} ms")
            )
    return Outcome("failed" if failures else "passed", len(edges), tuple(failures))


def _after(
    trigger: Expr, within_ms: int, condition: Expr, until: Expr | None, samples: Samples
) -> Outcome:
    active = truth(trigger, samples)
    released = truth(until, samples) if until is not None else [False] * samples.count
    violations = [not value for value in truth(condition, samples)]
    edges = rising_edges(active)
    delay = _ceil_steps(within_ms, samples.step_ms)  # first sample with t >= t_edge + D
    failures: list[FailureWindow] = []
    for edge in edges:
        end = edge + 1
        while end < samples.count and active[end] and not released[end]:
            end += 1
        start = edge + delay
        if start >= end:
            continue  # the trigger ended before the deadline: nothing to check
        for first, last in _runs(violations, start, end):
            failures.append(
                _window(samples, first, last, f"did not hold {within_ms} ms after the trigger")
            )
    return Outcome("failed" if failures else "passed", len(edges), tuple(failures))


def _ends(until: Expr | None, edges: Sequence[int], samples: Samples) -> list[int]:
    """For each trigger edge, the next sample after it where ``until`` becomes true."""
    if until is None:
        return [samples.count] * len(edges)
    releases = rising_edges(truth(until, samples))
    return [next((r for r in releases if r > edge), samples.count) for edge in edges]


def _once(
    trigger: Expr, within_ms: int, condition: Expr, until: Expr | None, samples: Samples
) -> Outcome:
    violations = [not value for value in truth(condition, samples)]
    edges = rising_edges(truth(trigger, samples))
    delay = _ceil_steps(within_ms, samples.step_ms)
    message = f"did not hold {within_ms} ms after the trigger"
    failures = [
        _window(samples, first, last, message)
        for edge, end in zip(edges, _ends(until, edges, samples), strict=True)
        for first, last in _runs(violations, edge + delay, max(edge + delay, end))
    ]
    return Outcome("failed" if failures else "passed", len(edges), tuple(failures))


def _holds(
    condition: Expr, for_ms: int, trigger: Expr, until: Expr | None, samples: Samples
) -> Outcome:
    violations = [not value for value in truth(condition, samples)]
    edges = rising_edges(truth(trigger, samples))
    span = _ceil_steps(for_ms, samples.step_ms)  # samples with t < t_edge + D
    failures: list[FailureWindow] = []
    for edge, release in zip(edges, _ends(until, edges, samples), strict=True):
        # With no release the check runs its full length, even past the end of the trace.
        end = min(edge + span, release) if release < samples.count else edge + span
        broken = _runs(violations, edge, min(end, samples.count))
        failures += [
            _window(samples, first, last, f"did not hold for {for_ms} ms") for first, last in broken
        ]
        if not broken and end > samples.count:
            message = f"the trace ended before {for_ms} ms had passed"
            failures.append(_window(samples, edge, samples.count - 1, message))
    return Outcome("failed" if failures else "passed", len(edges), tuple(failures))
