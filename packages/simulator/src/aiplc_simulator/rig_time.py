"""Plants with real process times (``docs/specs/plant-format.md`` §13, ADR-0020).

A plant with ``rig_time_of`` is a repository plant that stands for the named one. It may have longer
scenarios, and it must be the same machine: this module compares the two when the plants load.
"""

from __future__ import annotations

from dataclasses import replace

from aiplc_simulator.assertions.language import After, Eventually, Holds, Once, Temporal
from aiplc_simulator.loader import Plant
from aiplc_simulator.model import EstopFault, FaultSpec


def _without_durations(rule: Temporal) -> Temporal:
    match rule:
        case Eventually() | After() | Once():
            return replace(rule, within_ms=0)
        case Holds():
            return replace(rule, for_ms=0)
        case _:
            return rule


def _without_times(fault: FaultSpec) -> dict[str, object]:
    times = {"at_s", "duration_s"} if isinstance(fault, EstopFault) else {"at_s"}
    return fault.model_dump(exclude={"description", *times})


def same_machine_problems(rig: Plant, base: Plant) -> list[str]:
    """How ``rig`` differs from ``base`` in more than its process times. Empty when it may load."""
    problems: list[str] = []
    a, b = rig.spec, base.spec
    if b.rig_time_of is not None:
        problems.append(f"rig_time_of: {b.id!r} is a rig-time plant itself")
    for name in ("io", "interlocks", "timing"):
        if getattr(a, name) != getattr(b, name):
            problems.append(f"{name}: must equal {b.id}")
    if {f.id: _without_times(f) for f in a.faults} != {f.id: _without_times(f) for f in b.faults}:
        problems.append(f"faults: must equal {b.id} apart from their times")
    if {s.id: set(s.faults) for s in a.scenarios} != {s.id: set(s.faults) for s in b.scenarios}:
        problems.append(f"scenarios: must be those of {b.id}, with the same faults")

    if rig.assertions.keys() != base.assertions.keys():
        problems.append(f"assertions: must be those of {b.id}")
        return problems
    where = {rule.id: rule.scenarios for rule in b.assertions}
    for rule in a.assertions:
        ours, theirs = rig.assertions[rule.id], base.assertions[rule.id]
        if _without_durations(ours) != _without_durations(theirs) or (
            set(rule.scenarios or ()) != set(where[rule.id] or ())
        ):
            problems.append(f"assertions/{rule.id}: must be the same check as in {b.id}")
        elif (
            # `after` is how fast the program must react: a safety tolerance, not a process time.
            isinstance(ours, After)
            and isinstance(theirs, After)
            and ours.within_ms > theirs.within_ms
        ):
            limit = f"{theirs.within_ms} ms, as in {b.id}"
            problems.append(f"assertions/{rule.id}: may not allow more than {limit}")
    return problems
