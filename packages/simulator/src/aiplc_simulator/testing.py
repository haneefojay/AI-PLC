"""A stand-in PLC for tests that need no runtime.

:func:`run_soft` steps a plant through a scenario with a Python function in place of the PLC
program. The function sees the inputs the plant presented and returns the outputs, with a
configurable delay in steps (the real runtime reacted within one step in B2). It never replaces
the real runtime for verification: reference suites and runs always use
:class:`~aiplc_simulator.runner.ScenarioRunner`.
"""

from __future__ import annotations

from collections import deque
from collections.abc import Callable, MutableMapping

from aiplc_simulator.engine import SimulationEngine, image_for
from aiplc_simulator.evaluation import build_trace
from aiplc_simulator.loader import Plant
from aiplc_simulator.model import Table
from aiplc_simulator.trace import RuntimeIdentity, ToolIdentity, Trace

IoValue = bool | int
Logic = Callable[[dict[str, IoValue], MutableMapping[str, object]], dict[str, IoValue]]

SOFT_COMPILER = ToolIdentity(name="soft-plc", version="0")
SOFT_RUNTIME = RuntimeIdentity(version="soft-plc", image="none")


def run_soft(
    plant: Plant, scenario_id: str, logic: Logic, *, latency_steps: int = 1, seed: int = 0
) -> Trace:
    """Run ``scenario_id`` with ``logic`` as the PLC and return the judged trace.

    An output computed from the inputs of sample ``k`` appears at sample ``k + latency_steps``.
    """
    if latency_steps < 1:
        raise ValueError("latency_steps must be at least 1")
    image = image_for(plant)
    engine = SimulationEngine(plant, scenario_id, image, seed=seed)
    engine.prime()
    inputs = [p for p in plant.spec.io if p.direction == "input"]
    outputs = [p for p in plant.spec.io if p.direction == "output"]
    memory: dict[str, object] = {}
    pending: deque[dict[str, IoValue]] = deque()
    while not engine.done:
        seen: dict[str, IoValue] = {
            p.tag: image.discrete_inputs[p.address]
            if p.table is Table.DISCRETE_INPUTS
            else image.input_registers[p.address]
            for p in inputs
        }
        pending.append(logic(seen, memory))
        if len(pending) >= latency_steps:
            written = pending.popleft()
            for point in outputs:
                value = written.get(point.tag, False if point.type == "BOOL" else 0)
                if point.table is Table.COILS:
                    image.coils[point.address] = bool(value)
                else:
                    image.holding_registers[point.address] = int(value)
        engine.step()
    return build_trace(
        engine,
        program_sha256="0" * 64,
        compiler=SOFT_COMPILER,
        runtime=SOFT_RUNTIME,
        modbus_requests=0,
        late_steps=0,
    )
