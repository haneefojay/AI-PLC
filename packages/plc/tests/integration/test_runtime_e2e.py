"""End to end: compile, package, upload and run a program on OpenPLC Runtime v4.

The runtime (compose profile ``plc``) polls a Modbus TCP test plant served by this test process,
as ADR-0004 decides. Driving the plant's pushbuttons must move the program's outputs.

Environment (all optional):

- ``AIPLC_IT_PLANT_HOST``: how the runtime container reaches this process
  (default ``host.docker.internal``, mapped by ``compose.yaml``).
- ``AIPLC_IT_PLANT_BIND``: the address the test plant listens on (default ``0.0.0.0``, because
  the runtime connects from the Docker network, not from loopback).
"""

from __future__ import annotations

import asyncio
import os
import time
from collections.abc import AsyncIterator, Callable
from pathlib import Path

import pytest

from aiplc_core.kernel.config import Settings
from aiplc_plc import pins
from aiplc_plc.compiler import CompiledProgram, CompilerService
from aiplc_plc.packaging import ModbusIoPoint, ModbusTcpDevice, ProgramPackager
from aiplc_plc.runtime import OpenPlcV4Adapter, RuntimeState, tls_verification
from aiplc_simulator.modbus_slave import ModbusSlaveServer
from aiplc_simulator.motor_plant import MotorTestPlant

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).parents[1] / "fixtures"
# The program scans every 20 ms and the runtime polls the plant every 20 ms; allow for a
# reconnect and a slow CI runner, but fail long before a human would notice.
REACTION_TIMEOUT_S = 3.0


@pytest.fixture
async def runtime(settings: Settings) -> AsyncIterator[OpenPlcV4Adapter]:
    if settings.plc_runtime_password is None:
        pytest.fail("AIPLC_PLC_RUNTIME_PASSWORD is not set (see .env.example)")
    adapter = OpenPlcV4Adapter(
        settings.plc_runtime_url,
        username=settings.plc_runtime_username,
        password=settings.plc_runtime_password.get_secret_value(),
        image=settings.plc_runtime_image,
        verify=tls_verification(
            settings.plc_runtime_ca_file, verify=settings.plc_runtime_tls_verify
        ),
    )
    async with adapter:
        yield adapter
        if (await adapter.status()).state is RuntimeState.RUNNING:
            await adapter.stop()


async def _until(condition: Callable[[], bool], timeout_s: float = REACTION_TIMEOUT_S) -> float:
    """Wait for ``condition``; return how long it took, or fail."""
    started = time.monotonic()
    while not condition():
        if time.monotonic() - started > timeout_s:
            pytest.fail(f"condition not met within {timeout_s} s")
        await asyncio.sleep(0.01)
    return time.monotonic() - started


def _plant_device(port: int) -> ModbusTcpDevice:
    return ModbusTcpDevice(
        name="motor_plant",
        host=os.environ.get("AIPLC_IT_PLANT_HOST", "host.docker.internal"),
        port=port,
        timeout_ms=500,
        io_points=[
            ModbusIoPoint(
                function_code=2, offset=0, iec_location="%IX0.0", length=4, cycle_time_ms=20
            ),
            ModbusIoPoint(
                function_code=15, offset=0, iec_location="%QX0.0", length=2, cycle_time_ms=20
            ),
        ],
    )


async def test_motor_program_runs_against_the_test_plant(
    runtime: OpenPlcV4Adapter, compiler: CompilerService
) -> None:
    assert await runtime.version() == pins.RUNTIME_VERSION

    program = await asyncio.to_thread(
        compiler.compile_for_runtime, (FIXTURES / "motor_start_stop.st").read_text()
    )
    assert isinstance(program, CompiledProgram), program

    plant = MotorTestPlant(feedback_delay_s=0.1)
    bind = os.environ.get("AIPLC_IT_PLANT_BIND", "0.0.0.0")  # noqa: S104 - see module docstring
    async with ModbusSlaveServer(plant.image, host=bind, port=0) as server:
        simulation = asyncio.create_task(plant.simulate())
        try:
            package = ProgramPackager().package(program, [_plant_device(server.port)])
            if (await runtime.status()).state is RuntimeState.RUNNING:
                await runtime.stop()
            build = await runtime.upload(package)
            assert build.runtime_version == pins.RUNTIME_VERSION
            await runtime.start()
            await runtime.wait_for_state(RuntimeState.RUNNING)

            # Idle: the runtime polls the plant and the motor stays off.
            await _until(lambda: server.requests_served > 10)
            assert not plant.output("MOTOR")

            # START_PB latches the motor; the plant then confirms it is running.
            plant.set_input("START_PB", True)
            await _until(lambda: plant.output("MOTOR"))
            plant.set_input("START_PB", False)
            await _until(lambda: plant.image.discrete_inputs[3])  # RUN_FB
            await asyncio.sleep(0.3)
            assert plant.output("MOTOR"), "the motor must stay latched after START_PB is released"
            assert not plant.output("FAULT")

            # ESTOP drops the motor and it does not restart when ESTOP is released.
            plant.set_input("ESTOP", True)
            await _until(lambda: not plant.output("MOTOR"))
            plant.set_input("ESTOP", False)
            await asyncio.sleep(0.3)
            assert not plant.output("MOTOR")

            # A motor that never confirms it runs trips FAULT after the 2 s feedback timer.
            plant.feedback_healthy = False
            plant.set_input("START_PB", True)
            await _until(lambda: plant.output("MOTOR"))
            plant.set_input("START_PB", False)
            await _until(lambda: plant.output("FAULT"), timeout_s=2.0 + REACTION_TIMEOUT_S)
            await _until(lambda: not plant.output("MOTOR"))

            await runtime.stop()
            await runtime.wait_for_state(RuntimeState.STOPPED)
        finally:
            simulation.cancel()
            await simulation
