"""The link test on the real runtime with the simulated board (``-m integration``)."""

from __future__ import annotations

import asyncio

import pytest

from aiplc_core.kernel.config import Settings
from aiplc_core.modules.plants import reference_toolchain
from aiplc_plc.runtime import OpenPlcV4Adapter
from aiplc_simulator.board import REPOSITORY
from aiplc_simulator.reference import open_scenario_runner
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.simulated_board import SimulatedBoard
from aiplc_simulator.target import plant_profile
from aiplc_worker import link_test

pytestmark = pytest.mark.integration


@pytest.mark.parametrize("pull_the_cable", [False, True])
async def test_the_link_test_sees_a_good_link_and_a_lost_one(pull_the_cable: bool) -> None:
    plant = PlantRegistry(REPOSITORY / "plants").get("wastewater-rig")
    profile = plant_profile(plant)
    lines: list[str] = []
    answered = asyncio.Event()

    def report(line: str) -> None:
        lines.append(line)
        if "The board answers." in line:
            answered.set()

    async with (
        open_scenario_runner(reference_toolchain(Settings())) as runner,
        SimulatedBoard(plant, profile) as board,
    ):
        runtime = runner._runtime  # pyright: ignore[reportPrivateUsage]
        assert isinstance(runtime, OpenPlcV4Adapter)
        port = await board.listen("0.0.0.0")  # noqa: S104 - the container has its own network

        async def pull() -> None:
            await answered.wait()
            board.plugged = False
            await asyncio.sleep(0.8)
            board.plugged = True

        cable = asyncio.create_task(pull()) if pull_the_cable else None
        result = await link_test.try_link(
            runtime,
            runner._compiler.compile_for_runtime,  # pyright: ignore[reportPrivateUsage]
            plant,
            profile,
            f"tcp:host.docker.internal:{port}",
            seconds=6,
            report=report,
        )
        await runtime.stop()
        if cable is not None:
            await cable
    assert result.first_signal_s is not None and result.first_signal_s < 5
    assert result.up_at_the_end
    assert result.drops == (1 if pull_the_cable else 0), lines
    assert result.ok is not pull_the_cable
    assert board.outputs_on() == []
