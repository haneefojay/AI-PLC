"""The reference ladders on the real compiler and the real OpenPLC Runtime v4 (``-m integration``).

A golden ladder and the hand-written golden ST of a plant must be the same machine: the ladder's
traces are compared with the committed reference traces of the ST program.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest

from aiplc_core.kernel.config import Settings
from aiplc_core.modules.agent.bench import bench
from aiplc_core.modules.plants import reference_toolchain
from aiplc_ladder import compile_ladder, parse_ladder
from aiplc_simulator.compare import compare_traces
from aiplc_simulator.reference import open_scenario_runner
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.runner import ScenarioRunner

pytestmark = pytest.mark.integration

ROOT = Path(__file__).parents[4]
REGISTRY = PlantRegistry(ROOT / "plants")


@pytest.fixture
async def runner() -> AsyncIterator[ScenarioRunner]:
    async with open_scenario_runner(reference_toolchain(Settings())) as opened:
        yield opened


def _read(name: str) -> Any:
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def _source(name: str) -> str:
    return compile_ladder(parse_ladder(_read(name))).source


@pytest.mark.parametrize("plant_id", ["motor-start-stop", "tank-fill-drain", "wastewater-sbr"])
async def test_golden_ladders_match_the_reference_traces(
    runner: ScenarioRunner, plant_id: str
) -> None:
    plant = REGISTRY.get(plant_id)
    program = await runner.compile(_source(f"plants/{plant_id}/golden.ladder.json"))
    problems: list[str] = []
    for scenario in plant.spec.scenarios:
        trace = await runner.run(plant, program, scenario.id)
        problems += [f"{scenario.id}: {a.id}" for a in trace.assertions if a.status != "passed"]
        reference = REGISTRY.reference_trace(plant_id, scenario.id)
        problems += [f"{scenario.id}: {text}" for text in compare_traces(reference, trace)]
    assert problems == []


@pytest.mark.parametrize(
    ("plant_id", "file", "scenario", "fails"),
    [
        ("motor-start-stop", "no-latch", "normal", "A2"),
        ("tank-fill-drain", "stuck-switch-ignored", "stuck-high-switch", "A1"),
        ("wastewater-sbr", "sensor-always-trusted", "turbidity-fails-low", "A15"),
    ],
)
async def test_known_bad_ladders_fail_their_named_assertion(
    runner: ScenarioRunner, plant_id: str, file: str, scenario: str, fails: str
) -> None:
    plant = REGISTRY.get(plant_id)
    program = await runner.compile(_source(f"plants/{plant_id}/known-bad/{file}.ladder.json"))
    trace = await runner.run(plant, program, scenario)
    assert trace.outcome == "failed"
    assert trace.result(fails).status == "failed"


async def test_the_batch_sequence_passes_its_bench(runner: ScenarioRunner) -> None:
    plant = bench(_read("schemas/examples/io-spec/valid-batch-mixer.json"))
    program = await runner.compile(_source("schemas/examples/ladder/valid-batch-mixer.json"))
    for scenario in plant.spec.scenarios:
        trace = await runner.run(plant, program, scenario.id)
        assert [a.id for a in trace.assertions if a.status != "passed"] == [], scenario.id
