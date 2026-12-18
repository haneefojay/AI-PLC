"""The scenario runner, end to end over real Modbus TCP, with a fake runtime in place of OpenPLC.

The fake runtime (``conftest.FakeRuntime``) reads the device list from the uploaded package,
exactly as the real runtime's Modbus master plugin does, and polls the plant with pymodbus: FC2
for the inputs and FC15 for the outputs, running a start/stop latch in Python between them.
"""

from __future__ import annotations

from typing import Any

import pytest

from aiplc_plc.runtime import RuntimeState
from aiplc_simulator.errors import PlantNotPolledError
from aiplc_simulator.loader import Plant
from aiplc_simulator.runner import PreparedProgram, RunnerConfig, ScenarioRunner

CONFIG = RunnerConfig(plant_host="127.0.0.1", bind_host="127.0.0.1")


async def test_a_run_over_modbus_is_judged(
    short_plant: Plant, prepared_program: PreparedProgram, fake_runtime_cls: type[Any]
) -> None:
    runtime = fake_runtime_cls()
    runtime.state = RuntimeState.RUNNING  # left running by an earlier run: stopped first
    runner = ScenarioRunner(compiler=None, runtime=runtime, config=CONFIG)  # type: ignore[arg-type]
    trace = await runner.run(short_plant, prepared_program, "short")
    assert runtime.calls == ["stop", "upload", "start", "stop"]
    assert trace.outcome == "passed", [(r.id, r.failures) for r in trace.assertions]
    assert trace.stats.modbus_requests > 0
    assert trace.stats.scan_count is None
    assert any(trace.signal("MOTOR").values)
    assert {r.id for r in trace.assertions} >= {"A1", "SR-ESTOP", "SR-STARTUP"}


async def test_a_plc_that_never_polls_raises_instead_of_passing(
    short_plant: Plant, prepared_program: PreparedProgram, fake_runtime_cls: type[Any]
) -> None:
    runtime = fake_runtime_cls(poll=False)
    runner = ScenarioRunner(compiler=None, runtime=runtime, config=CONFIG)  # type: ignore[arg-type]
    with pytest.raises(PlantNotPolledError):
        await runner.run(short_plant, prepared_program, "short")
    assert runtime.calls[-1] == "stop"
