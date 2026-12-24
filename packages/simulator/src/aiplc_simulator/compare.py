"""Trace equivalence (``docs/specs/trace-format.md`` §5).

The runtime runs in real time without real-time scheduling, so two runs of the same program,
plant, scenario and seed differ by a step or two in when things happen. Traces are compared for
equivalence: identical assertion results, the same digital transitions within a timing
tolerance, and analog values within a band.
"""

from __future__ import annotations

from collections.abc import Sequence

from aiplc_simulator.trace import Trace, TraceSignal

TOLERANCE_STEPS = 2
#: For plants with real process times: sensor noise on a slow curve moves a step change by seconds.
RIG_TIME_TOLERANCE_STEPS = 100
ANALOG_BAND_FRACTION = 0.01
ANALOG_BAND_MIN = 1.0
MAX_DIFFERENCES = 20


def _transitions(values: Sequence[bool | int | float]) -> list[tuple[int, bool]]:
    return [(i, bool(values[i])) for i in range(1, len(values)) if values[i] != values[i - 1]]


def _compare_digital(
    name: str, reference: TraceSignal, other: TraceSignal, tolerance: int
) -> list[str]:
    a = _transitions(reference.values)
    b = _transitions(other.values)
    if [value for _, value in a] != [value for _, value in b]:
        return [
            f"{name}: transitions differ ({len(a)} in the reference, {len(b)} in this run; "
            f"first at sample {a[0][0] if a else '-'} vs {b[0][0] if b else '-'})"
        ]
    return [
        f"{name}: change to {value_a} at sample {index_a} vs {index_b} "
        f"(more than {tolerance} steps apart)"
        for (index_a, value_a), (index_b, _) in zip(a, b, strict=True)
        if abs(index_a - index_b) > tolerance
    ]


def _band(values: Sequence[bool | int | float]) -> float:
    numbers = [float(value) for value in values]
    span = (max(numbers) - min(numbers)) if numbers else 0.0
    return max(ANALOG_BAND_MIN, ANALOG_BAND_FRACTION * span)


def _compare_analog(
    name: str, reference: TraceSignal, other: TraceSignal, tolerance: int
) -> list[str]:
    band = _band(reference.values)
    a = [float(value) for value in reference.values]
    b = [float(value) for value in other.values]
    for index, value in enumerate(a):
        window = b[max(0, index - tolerance) : index + tolerance + 1]
        if window and min(abs(value - candidate) for candidate in window) > band:
            nearest = b[min(index, len(b) - 1)] if b else None
            return [f"{name}: {value:g} at sample {index} vs {nearest} (band ±{band:g})"]
    return []


def compare_traces(
    reference: Trace, other: Trace, *, tolerance_steps: int = TOLERANCE_STEPS
) -> list[str]:
    """Differences that make ``other`` not equivalent to ``reference``; empty when equivalent."""
    problems: list[str] = []
    for field in ("plant", "scenario", "faults", "step_ms"):
        if getattr(reference, field) != getattr(other, field):
            problems.append(f"{field}: {getattr(reference, field)!r} vs {getattr(other, field)!r}")
    if abs(reference.duration_ms - other.duration_ms) > tolerance_steps * reference.step_ms:
        problems.append(f"duration_ms: {reference.duration_ms} vs {other.duration_ms}")

    results_a = [(r.id, r.status, r.checks) for r in reference.assertions]
    results_b = [(r.id, r.status, r.checks) for r in other.assertions]
    if results_a != results_b:
        changed = sorted(set(results_a) ^ set(results_b))
        problems.append(f"assertion results differ: {changed}")

    names_a = [(s.name, s.type, s.actual_signal) for s in reference.signals]
    names_b = [(s.name, s.type, s.actual_signal) for s in other.signals]
    if names_a != names_b:
        problems.append("signal lists differ")
        return problems

    for signal_a, signal_b in zip(reference.signals, other.signals, strict=True):
        if signal_a.type == "BOOL":
            problems.extend(_compare_digital(signal_a.name, signal_a, signal_b, tolerance_steps))
        else:
            problems.extend(_compare_analog(signal_a.name, signal_a, signal_b, tolerance_steps))
        if len(problems) >= MAX_DIFFERENCES:
            break
    return problems[:MAX_DIFFERENCES]
