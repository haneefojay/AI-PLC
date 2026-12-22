"""Fixed bounds of a run (docs/specs/runs.md section 3, ADR-0016, trace-format.md section 6)."""

from __future__ import annotations

import math

from aiplc_simulator.loader import Plant

#: Compiling (the compiler container) and starting the sandbox pair.
COMPILE_BUDGET_SECONDS = 60
SANDBOX_START_BUDGET_SECONDS = 60
#: Per scenario: the runtime reset (stop, upload, build, start; about 4 s measured) and the
#: trace transfer.
SCENARIO_OVERHEAD_SECONDS = 20
#: Storing results and traces at the end.
EVALUATION_BUDGET_SECONDS = 30

#: ``trace.v1`` bounds: samples per trace and signals per trace.
MAX_TRACE_SAMPLES = 12_000
MAX_TRACE_SIGNALS = 200
#: Canonical JSON bytes the worker accepts for one trace before it parses it.
MAX_TRACE_BYTES = 64 * 1024 * 1024

#: ``internal-values.v1`` bounds: reads per scenario, and values in all.
MAX_INTERNAL_READS = 12_000
MAX_INTERNAL_CELLS = 2_400_000
#: Values sent live: more would let them outgrow the I/O samples (ADR-0019 section 3).
MAX_LIVE_VALUES = 96

#: Live view: at most 10 samples per second, sent about every 500 ms (run-events.v1).
LIVE_MAX_HZ = 10
LIVE_CHUNK_MS = 500

#: The Modbus port the driver listens on inside the sandbox (loopback only).
SANDBOX_MODBUS_PORT = 5020


def time_limit_seconds(plant: Plant, *, cap_seconds: int) -> int:
    """The run's wall-clock limit: fixed budgets plus every scenario, capped."""
    total = COMPILE_BUDGET_SECONDS + SANDBOX_START_BUDGET_SECONDS + EVALUATION_BUDGET_SECONDS
    for scenario in plant.spec.scenarios:
        total += math.ceil(scenario.duration_s) + SCENARIO_OVERHEAD_SECONDS
    return min(total, cap_seconds)


def sample_every_steps(step_ms: int) -> int:
    """Decimation for the live view so it sends at most :data:`LIVE_MAX_HZ` samples a second."""
    return max(1, math.ceil(1000 / (LIVE_MAX_HZ * step_ms)))
