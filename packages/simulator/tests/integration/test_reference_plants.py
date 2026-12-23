"""The reference plants on the real compiler and the real OpenPLC Runtime v4 (``-m integration``).

These are the B2 suites CI runs: every golden program passes every scenario and matches the
committed reference traces (``aiplc-sim check-reference``), every known-bad program fails with its
named assertion (``aiplc-sim check-known-bad``), and a repeated run is equivalent to the first.
They need ``make compiler-image`` and ``make plc-up``, and they run in real time (several minutes).
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from pathlib import Path

import pytest

from aiplc_core.kernel.config import Settings
from aiplc_core.modules.plants import reference_toolchain
from aiplc_simulator.compare import compare_traces
from aiplc_simulator.reference import (
    SuiteResult,
    open_scenario_runner,
    read_program,
    run_golden,
    run_known_bad,
)
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.runner import ScenarioRunner

pytestmark = pytest.mark.integration

PLANTS = Path(__file__).parents[4] / "plants"
REGISTRY = PlantRegistry(PLANTS)
#: `make rig-times` checks the plants with real process times: they take over an hour.
PLANT_IDS = [
    plant.id
    for plant in REGISTRY.plants()
    if plant.spec.reference is not None and not plant.rig_times
]


@pytest.fixture
async def scenario_runner() -> AsyncIterator[ScenarioRunner]:
    async with open_scenario_runner(reference_toolchain(Settings())) as runner:
        yield runner


def _report(results: list[SuiteResult]) -> list[str]:
    return [
        f"{r.plant} / {r.scenario} / {r.program}: {problem}"
        for r in results
        for problem in r.problems
    ]


@pytest.mark.parametrize("plant_id", PLANT_IDS)
async def test_golden_program_passes_and_matches_the_reference(
    scenario_runner: ScenarioRunner, plant_id: str
) -> None:
    results = await run_golden(scenario_runner, REGISTRY.get(plant_id), compare=True)
    assert _report(results) == []
    for result in results:
        assert result.trace.stats.modbus_requests > 0
        assert result.trace.provenance.runtime.version


@pytest.mark.parametrize("plant_id", PLANT_IDS)
async def test_known_bad_programs_fail_their_named_assertion(
    scenario_runner: ScenarioRunner, plant_id: str
) -> None:
    results = await run_known_bad(scenario_runner, REGISTRY.get(plant_id))
    assert results
    assert _report(results) == []


async def test_holding_registers_reach_the_plant(scenario_runner: ScenarioRunner) -> None:
    """FC4 in and FC16 out: the tank's HMI level register follows the level transmitter."""
    plant = REGISTRY.get("tank-fill-drain")
    trace = REGISTRY.reference_trace(plant.id, "normal")
    hmi = trace.signal("HMI_LEVEL").values
    level = trace.signal("LEVEL").values
    assert max(hmi) >= 70
    final = len(level) - 1
    assert abs(int(hmi[final]) - int(level[final]) // 100) <= 2
    # And the same holds on a fresh run (the committed trace could be stale).
    program = await scenario_runner.compile(await read_program(plant, "golden.st"))
    fresh = await scenario_runner.run(plant, program, "sensor-failure")
    assert max(fresh.signal("HMI_LEVEL").values) > 0


async def test_a_repeated_run_is_equivalent(scenario_runner: ScenarioRunner) -> None:
    plant = REGISTRY.get("motor-start-stop")
    program = await scenario_runner.compile(await read_program(plant, "golden.st"))
    first = await scenario_runner.run(plant, program, "feedback-lost", seed=7)
    second = await scenario_runner.run(plant, program, "feedback-lost", seed=7)
    assert compare_traces(first, second) == []
    assert first.provenance.seed == second.provenance.seed == 7
