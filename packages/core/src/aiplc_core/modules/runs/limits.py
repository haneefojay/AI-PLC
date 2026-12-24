"""Fixed bounds of a run (docs/specs/runs.md section 3, ADR-0016, trace-format.md section 6)."""

from __future__ import annotations

import math
from collections.abc import Sequence
from typing import Any

from aiplc_simulator.loader import MAX_RIG_TIME_SAMPLES, Plant

#: Compiling (the compiler container) and starting the sandbox pair.
COMPILE_BUDGET_SECONDS = 60
SANDBOX_START_BUDGET_SECONDS = 60
#: Per scenario: the runtime reset (stop, upload, build, start; about 4 s measured) and the
#: trace transfer.
SCENARIO_OVERHEAD_SECONDS = 20
#: What the steps around the scenarios take as a rule: only for the estimate shown to members.
TYPICAL_START_SECONDS = 15
TYPICAL_SCENARIO_OVERHEAD_SECONDS = 5
#: Storing results and traces at the end.
EVALUATION_BUDGET_SECONDS = 30

#: ``trace.v1`` bound: signals per trace. Its samples are bounded by ``Plant.max_samples``.
MAX_TRACE_SIGNALS = 200
#: Canonical JSON bytes the worker accepts for one trace before it parses it.
MAX_TRACE_BYTES = 64 * 1024 * 1024

#: ``internal-values.v1`` bounds: reads per scenario, and values in all.
MAX_INTERNAL_READS = MAX_RIG_TIME_SAMPLES
MAX_INTERNAL_CELLS = 2_400_000
#: Values sent live: more would let them outgrow the I/O samples (ADR-0019 section 3).
MAX_LIVE_VALUES = 96

#: Live view: at most 10 samples per second, sent about every 500 ms (run-events.v1).
LIVE_MAX_HZ = 10
LIVE_CHUNK_MS = 500
#: A long run sends less, so that an hour of it can still be replayed (runs.v1 section 12).
LONG_LIVE_MAX_HZ = 1
LONG_LIVE_CHUNK_MS = 2000

#: The Modbus port the driver listens on inside the sandbox (loopback only).
SANDBOX_MODBUS_PORT = 5020


def time_limit_seconds(plant: Plant, *, cap_seconds: int) -> int:
    """The run's wall-clock limit: fixed budgets plus every scenario, capped."""
    total = COMPILE_BUDGET_SECONDS + SANDBOX_START_BUDGET_SECONDS + EVALUATION_BUDGET_SECONDS
    for scenario in plant.spec.scenarios:
        total += math.ceil(scenario.duration_s) + SCENARIO_OVERHEAD_SECONDS
    return min(total, cap_seconds)


def sample_every_steps(plant: Plant) -> int:
    """Decimation for the live view, so it sends at most that many samples a second."""
    hz = LONG_LIVE_MAX_HZ if plant.rig_times else LIVE_MAX_HZ
    return max(1, math.ceil(1000 / (hz * plant.spec.timing.step_ms)))


def live_chunk_ms(plant: Plant) -> int:
    return LONG_LIVE_CHUNK_MS if plant.rig_times else LIVE_CHUNK_MS


def seconds_left(
    scenarios: Sequence[dict[str, Any]], done: int, *, in_scenario_for: float | None
) -> int:
    """About how long the planned scenarios after the first ``done`` still take.

    ``in_scenario_for`` is how long the current one has run, or None before it started.
    """
    left = 0.0
    for scenario in scenarios[done:]:
        left += scenario["duration_ms"] / 1000 + TYPICAL_SCENARIO_OVERHEAD_SECONDS
    if in_scenario_for is None:
        return math.ceil(left)
    current = scenarios[done]["duration_ms"] / 1000 if done < len(scenarios) else 0.0
    return math.ceil(left - min(in_scenario_for, current))
