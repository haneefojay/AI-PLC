"""The benchmark tasks' programs on the real compiler and OpenPLC Runtime v4 (``-m integration``).

``make integration-tasks``; real time, about 15 minutes for the ten tasks.
"""

from __future__ import annotations

import re
from collections.abc import AsyncIterator

import pytest

from aiplc_agent.engine import ST_PROMPT_VERSION, st_prompt
from aiplc_core.kernel.config import Settings
from aiplc_core.modules.evaluation import Task, TaskSet
from aiplc_core.modules.plants import reference_toolchain
from aiplc_ladder import compile_ladder
from aiplc_simulator.reference import open_scenario_runner
from aiplc_simulator.runner import ScenarioRunner

pytestmark = pytest.mark.integration
each_task = pytest.mark.parametrize("task", TaskSet().tasks, ids=lambda task: task.id)


@pytest.fixture
async def runner() -> AsyncIterator[ScenarioRunner]:
    async with open_scenario_runner(reference_toolchain(Settings())) as opened:
        yield opened


@each_task
async def test_the_passing_program_passes_visible_and_held_out(
    runner: ScenarioRunner, task: Task
) -> None:
    program = await runner.compile(compile_ladder(task.passing).source)
    failed: list[str] = []
    for plant in (task.visible, task.held_out):
        for scenario in plant.spec.scenarios:
            trace = await runner.run(plant, program, scenario.id)
            failed += [f"{scenario.id}: {a.id}" for a in trace.assertions if a.status != "passed"]
    assert failed == []


@each_task
async def test_the_failing_program_fails_only_its_named_check(
    runner: ScenarioRunner, task: Task
) -> None:
    program = await runner.compile(compile_ladder(task.failing).source)
    trace = await runner.run(task.visible, program, task.failing_scenario)
    assert {a.id for a in trace.assertions if a.status != "passed"} == {task.failing_check}


async def test_the_example_in_the_st_prompt_compiles(runner: ScenarioRunner) -> None:
    found = re.search(r"<example>\n(.*)\n</example>", st_prompt(ST_PROMPT_VERSION), re.DOTALL)
    assert found
    await runner.compile(found[1])
