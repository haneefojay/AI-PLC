"""Trace equivalence (``trace-format.md`` §5): timing tolerance, analog band, assertion results."""

from __future__ import annotations

from collections.abc import MutableMapping
from functools import cache
from pathlib import Path

from aiplc_simulator.compare import TOLERANCE_STEPS, compare_traces
from aiplc_simulator.loader import load_plant
from aiplc_simulator.testing import run_soft
from aiplc_simulator.trace import Trace, TraceSignal

PLANTS = Path(__file__).parents[3] / "plants"


def _latch(
    inputs: dict[str, bool | int], memory: MutableMapping[str, object]
) -> dict[str, bool | int]:
    running = (bool(inputs["START_PB"]) or bool(memory.get("on"))) and not inputs["STOP_PB"]
    running = running and not inputs["ESTOP"]
    memory["on"] = running
    return {"MOTOR": running, "FAULT": False}


@cache
def _base() -> Trace:
    return run_soft(load_plant(PLANTS / "motor-start-stop" / "plant.yaml"), "normal", _latch)


def _shift(trace: Trace, tag: str, steps: int) -> Trace:
    """``trace`` with signal ``tag`` delayed by ``steps`` samples (negative: earlier)."""
    signals: list[TraceSignal] = []
    for signal in trace.signals:
        values = list(signal.values)
        if signal.name == tag:
            values = (
                [values[0]] * steps + values[:-steps]
                if steps > 0
                else values[-steps:] + [values[-1]] * -steps
            )
        signals.append(signal.model_copy(update={"values": values}))
    return trace.model_copy(update={"signals": signals})


def test_a_trace_equals_itself() -> None:
    assert compare_traces(_base(), _base()) == []


def test_jitter_within_tolerance_is_equivalent() -> None:
    for steps in (1, TOLERANCE_STEPS, -TOLERANCE_STEPS):
        assert compare_traces(_base(), _shift(_base(), "MOTOR", steps)) == []


def test_jitter_beyond_tolerance_is_reported() -> None:
    problems = compare_traces(_base(), _shift(_base(), "MOTOR", TOLERANCE_STEPS + 1))
    assert problems
    assert all(problem.startswith("MOTOR:") for problem in problems)


def test_a_missing_transition_is_reported() -> None:
    signals = [
        s.model_copy(update={"values": [False] * len(s.values)}) if s.name == "MOTOR" else s
        for s in _base().signals
    ]
    problems = compare_traces(_base(), _base().model_copy(update={"signals": signals}))
    assert any("transitions differ" in problem for problem in problems)


def _with_state(trace: Trace, name: str, values: list[bool | int | float]) -> Trace:
    signals = [
        s.model_copy(update={"values": values}) if s.name == name else s for s in trace.signals
    ]
    return trace.model_copy(update={"signals": signals})


def test_analog_values_within_the_band_are_equivalent() -> None:
    count = len(_base().t_ms)
    flat: list[bool | int | float] = [50.0] * count
    reference = _with_state(_base(), "RUN_FB", [False] * count)
    # The motor plant has no analog signal: add a synthetic one to both traces. A flat signal
    # gets the minimum band (1.0).
    analog = reference.signals[0].model_copy(
        update={"name": "X.level", "kind": "state", "type": "REAL", "values": flat}
    )
    a = reference.model_copy(update={"signals": [*reference.signals, analog]})
    near = analog.model_copy(update={"values": [50.9] * count})
    far = analog.model_copy(update={"values": [52.0] * count})
    assert compare_traces(a, a.model_copy(update={"signals": [*reference.signals, near]})) == []
    problems = compare_traces(a, a.model_copy(update={"signals": [*reference.signals, far]}))
    assert problems == [problems[0]]
    assert problems[0].startswith("X.level:")


def test_different_assertion_results_are_reported() -> None:
    results = list(_base().assertions)
    results[0] = results[0].model_copy(update={"checks": results[0].checks + 1})
    problems = compare_traces(_base(), _base().model_copy(update={"assertions": results}))
    assert any(problem.startswith("assertion results differ") for problem in problems)


def test_a_different_scenario_is_reported() -> None:
    problems = compare_traces(_base(), _base().model_copy(update={"scenario": "other"}))
    assert problems == ["scenario: 'normal' vs 'other'"]


def test_a_different_actual_signal_is_reported() -> None:
    """``actual_signal`` is part of the signal list (trace-format.md §5 rule 1, §7)."""
    signals = [
        signal.model_copy(update={"actual_signal": "M1.running"})
        if signal.name == "RUN_FB"
        else signal
        for signal in _base().signals
    ]
    problems = compare_traces(_base(), _base().model_copy(update={"signals": signals}))
    assert problems == ["signal lists differ"]
