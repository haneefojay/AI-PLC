"""The scenario runner, end to end over real Modbus TCP, with a fake runtime in place of OpenPLC.

The fake runtime reads the device list from the uploaded package, exactly as the real runtime's
Modbus master plugin does, and polls the plant with pymodbus: FC2 for the inputs and FC15 for
the outputs, running a start/stop latch in Python between them.
"""

from __future__ import annotations

import asyncio
import contextlib
import io
import json
import zipfile
from pathlib import Path
from typing import Any

import pytest
import yaml
from pymodbus.client import AsyncModbusTcpClient

from aiplc_plc.compiler import CompiledProgram, CompileResult
from aiplc_plc.diagnostics import CompilerIdentity
from aiplc_plc.runtime import BuildResult, RuntimeState, RuntimeStatus
from aiplc_simulator.errors import PlantNotPolledError
from aiplc_simulator.loader import Plant, load_plant_document
from aiplc_simulator.runner import PreparedProgram, RunnerConfig, ScenarioRunner, program_sha256
from aiplc_simulator.trace import ToolIdentity

PLANTS = Path(__file__).parents[3] / "plants"
SOURCE = "PROGRAM p END_PROGRAM\nCONFIGURATION Config0 END_CONFIGURATION\n"


def short_motor_plant() -> Plant:
    """The motor plant cut to one 5 s scenario (the shortest allowed), so a run stays short."""
    document: dict[str, Any] = yaml.safe_load(
        (PLANTS / "motor-start-stop" / "plant.yaml").read_text(encoding="utf-8")
    )
    document["timing"]["startup_s"] = 0.5
    document["scenarios"] = [
        {
            "id": "short",
            "description": "Start, then stop.",
            "duration_s": 5,
            "actions": [
                {"at_s": 0.75, "press": "START_PB", "hold_s": 0.3},
                {"at_s": 3.5, "press": "STOP_PB", "hold_s": 0.3},
            ],
        }
    ]
    document["assertions"] = [
        {
            "id": "A1",
            "text": "The motor runs within 0.5 s of START.",
            "expression": "eventually(MOTOR, within: 500ms) after START_PB",
        }
    ]
    document.pop("reference", None)
    return load_plant_document(document)


def prepared() -> PreparedProgram:
    compiled = CompiledProgram(
        source=SOURCE,
        result=CompileResult(
            ok=True,
            diagnostics=[],
            compiler=CompilerIdentity(name="strucpp", version="1.0.0"),
            duration_ms=1,
            formatted="",
        ),
        files={"generated.hpp": "class Configuration_CONFIG0 : public ConfigurationInstance {};"},
    )
    return PreparedProgram(
        source=SOURCE,
        compiled=compiled,
        sha256=program_sha256(SOURCE),
        compiler=ToolIdentity(name="strucpp", version="1.0.0"),
    )


class FakeRuntime:
    """Polls the plant like the runtime's Modbus master, with a latch as the 'program'."""

    def __init__(self, *, poll: bool = True) -> None:
        self.poll = poll
        self.state = RuntimeState.STOPPED
        self.port: int | None = None
        self.calls: list[str] = []
        self._task: asyncio.Task[None] | None = None

    async def upload(self, package: bytes) -> BuildResult:
        self.calls.append("upload")
        with zipfile.ZipFile(io.BytesIO(package)) as archive:
            devices = json.loads(archive.read("conf/modbus_master.json"))
        self.port = devices[0]["config"]["port"]
        return BuildResult(duration_ms=1, logs=[], runtime_version="fake", runtime_image="fake")

    async def start(self) -> None:
        self.calls.append("start")
        self.state = RuntimeState.RUNNING
        if self.poll:
            self._task = asyncio.create_task(self._scan())

    async def stop(self) -> None:
        self.calls.append("stop")
        self.state = RuntimeState.STOPPED
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    async def status(self) -> RuntimeStatus:
        return RuntimeStatus(state=self.state, switch_position=None, raw="")

    async def wait_for_state(self, state: RuntimeState, timeout_seconds: float = 10.0) -> None:
        if self.state is not state:
            raise AssertionError(f"expected {state}, runtime is {self.state}")

    async def _scan(self) -> None:
        assert self.port is not None
        client = AsyncModbusTcpClient("127.0.0.1", port=self.port)
        await client.connect()
        running = False
        try:
            while True:
                bits = (await client.read_discrete_inputs(0, count=4)).bits
                start, stop, estop = bits[0], bits[1], bits[2]
                running = (start or running) and not stop and not estop
                await client.write_coils(0, [running, False])
                await asyncio.sleep(0.02)
        finally:
            client.close()


CONFIG = RunnerConfig(plant_host="127.0.0.1", bind_host="127.0.0.1")


async def test_a_run_over_modbus_is_judged() -> None:
    runtime = FakeRuntime()
    runtime.state = RuntimeState.RUNNING  # left running by an earlier run: stopped first
    runner = ScenarioRunner(compiler=None, runtime=runtime, config=CONFIG)  # type: ignore[arg-type]
    trace = await runner.run(short_motor_plant(), prepared(), "short")
    assert runtime.calls == ["stop", "upload", "start", "stop"]
    assert trace.outcome == "passed", [(r.id, r.failures) for r in trace.assertions]
    assert trace.stats.modbus_requests > 0
    assert trace.stats.scan_count is None
    assert any(trace.signal("MOTOR").values)
    assert {r.id for r in trace.assertions} >= {"A1", "SR-ESTOP", "SR-STARTUP"}


async def test_a_plc_that_never_polls_raises_instead_of_passing() -> None:
    runtime = FakeRuntime(poll=False)
    runner = ScenarioRunner(compiler=None, runtime=runtime, config=CONFIG)  # type: ignore[arg-type]
    with pytest.raises(PlantNotPolledError):
        await runner.run(short_motor_plant(), prepared(), "short")
    assert runtime.calls[-1] == "stop"
