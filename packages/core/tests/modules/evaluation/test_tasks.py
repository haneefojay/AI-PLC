"""Every benchmark task keeps the rules of docs/specs/benchmark.md section 1, on the soft PLC.

``integration/test_tasks_real.py`` runs the same programs on the real compiler and runtime.
"""

from __future__ import annotations

import json
import re
from collections.abc import MutableMapping
from typing import Any

import pytest

from aiplc_core.modules.agent.bench import validate as validate_spec
from aiplc_core.modules.evaluation.tasks import Task, TaskSet
from aiplc_ladder import LadderModel
from aiplc_ladder.testing import LadderInterpreter
from aiplc_simulator.loader import Plant
from aiplc_simulator.testing import IoValue, Logic, run_soft
from aiplc_simulator.trace import Trace

SET = TaskSet()
TASKS = SET.tasks
each_task = pytest.mark.parametrize("task", TASKS, ids=lambda task: task.id)


def soft(model: LadderModel, step_ms: int) -> Logic:
    """The ladder as a stand-in PLC that scans once per simulation step."""

    def logic(
        inputs: dict[str, IoValue], memory: MutableMapping[str, object]
    ) -> dict[str, IoValue]:
        plc = memory.setdefault("plc", LadderInterpreter(model))
        assert isinstance(plc, LadderInterpreter)
        scan = memory.get("scan", 0)
        assert isinstance(scan, int)
        memory["scan"] = scan + 1
        return plc.scan(inputs, scan * step_ms)

    return logic


def run(plant: Plant, model: LadderModel, latency: int = 1) -> dict[str, Trace]:
    logic = soft(model, plant.spec.timing.step_ms)
    return {
        s.id: run_soft(plant, s.id, logic, latency_steps=latency, seed=latency)
        for s in plant.spec.scenarios
    }


def failed(traces: dict[str, Trace]) -> dict[str, set[str]]:
    found = {
        name: {r.id for r in trace.assertions if r.status != "passed"}
        for name, trace in traces.items()
    }
    return {name: ids for name, ids in found.items() if ids}


def test_both_sets_cover_all_plants_and_difficulties() -> None:
    original = TaskSet("v1")
    assert len(original.tasks) == 10 and not original.changes()
    assert len(TASKS) == 24
    methods = [task.verification_method for task in TASKS]
    assert methods.count("composed_plant") == methods.count("specification") == 6
    plants = [task.plant for task in TASKS if task.verification_method == "reference_plant"]
    assert set(plants) == {"motor-start-stop", "tank-fill-drain", "wastewater-sbr"}
    assert all(plants.count(name) == 4 for name in set(plants))
    assert {task.level for task in TASKS} == {1, 2, 3}


@each_task
def test_product_checks_are_present(task: Task) -> None:
    if task.verification_method == "reference_plant":
        return
    shown = task.visible.document
    assert shown["components"] == task.held_out.document["components"]
    assert any(s["id"].startswith("emergency-") for s in shown["scenarios"])
    if task.verification_method == "composed_plant":
        assert shown["version"] == 2 and shown["components"]
        assert shown["faults"][0]["type"] == "stuck_sensor"
    else:
        assert not shown["components"]


@each_task
@pytest.mark.parametrize("latency", [1, 2, 3])
def test_the_passing_program_passes_visible_and_held_out(task: Task, latency: int) -> None:
    assert failed(run(task.visible, task.passing, latency)) == {}
    assert failed(run(task.held_out, task.passing, latency)) == {}


@each_task
@pytest.mark.parametrize("latency", [1, 2, 3])
def test_the_failing_program_fails_only_for_the_named_reason(task: Task, latency: int) -> None:
    found = failed(run(task.visible, task.failing, latency))
    assert found == {task.failing_scenario: {task.failing_check}}


@each_task
def test_every_check_is_exercised(task: Task) -> None:
    """In a visible scenario by the passing program. A check that never triggers proves nothing."""
    seen: set[str] = set()
    for trace in run(task.visible, task.passing).values():
        seen |= {r.id for r in trace.assertions if r.checks}
    assert {check["id"] for check in task.spec["assertions"]} <= seen
    [held_out] = run(task.held_out, task.passing).values()
    # The held-out scenario must test most of the requirements, not one corner of them.
    exercised = [r for r in held_out.assertions if r.checks and not r.fixed]
    assert len(exercised) * 2 >= len(task.spec["assertions"])


@each_task
def test_the_model_sees_the_visible_part_only(task: Task) -> None:
    validate_spec(task.spec)
    sent = json.dumps([task.spec, task.visible.document], ensure_ascii=False)
    [scenario] = task.held_out.spec.scenarios
    hidden = [scenario.id, scenario.description, "held"]
    hidden += [text for f in task.held_out.spec.faults for text in (f.id, f.description)]
    for text in hidden:
        assert text not in sent
    # The same checks, word for word, under other conditions.
    visible = {a.id: (a.text, a.expression) for a in task.visible.spec.assertions}
    assert {a.id: (a.text, a.expression) for a in task.held_out.spec.assertions}.items() <= (
        visible.items()
    )
    assert task.held_out.spec.io == task.visible.spec.io
    assert task.held_out.spec.interlocks == task.visible.spec.interlocks
    for shown in task.visible.spec.scenarios:
        assert (shown.actions, shown.initial, shown.faults) != (
            scenario.actions,
            scenario.initial,
            scenario.faults,
        )


@each_task
def test_a_scenario_says_how_it_starts(task: Task) -> None:
    """The specification has no field for it, so the description names what is different."""
    for scenario in task.visible.spec.scenarios:
        if scenario.initial is None:
            continue
        for name in (*scenario.initial.inputs, *scenario.initial.levels_l):
            assert re.search(rf"\b{name}\b", scenario.description), (scenario.id, name)


@each_task
def test_every_time_in_a_check_is_in_its_requirements(task: Task) -> None:
    """A check may not ask for a time that the description does not state (rule 1).

    A check may allow more or less than the stated time for the PLC's reaction, and its text says
    which time it is about. That time must be in one of the requirements the check names.
    """
    for check in task.spec["assertions"]:
        named: list[int] = task.sources[check["id"]]["requirements"]
        given = " ".join(task.description[number - 1] for number in named)
        for number in re.findall(r"(\d+(?:\.\d+)?) (?:s|NTU|%|times|batches)\b", check["text"]):
            assert re.search(rf"(?<![\d.]){re.escape(number)}(?![\d.]*\d)", given), (
                check["id"],
                number,
            )


@each_task
def test_every_requirement_is_checked(task: Task) -> None:
    used = {n for source in task.sources.values() for n in source["requirements"]}
    assert used == set(range(1, len(task.description) + 1))


@each_task
def test_sentences_name_only_known_tags(task: Task) -> None:
    words = set(re.findall(r"\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b", " ".join(task.description)))
    assert words <= task.io_tags


def test_the_tasks_are_what_was_locked() -> None:
    assert SET.changes() == []


def test_a_frozen_set_cannot_be_locked_again(tmp_path: Any) -> None:
    from datetime import date
    from shutil import copytree

    from aiplc_core.modules.evaluation.tasks import TaskError

    copytree(TaskSet("v1").directory / "motor-latch", tmp_path / "v9/motor-latch")
    first = TaskSet("v9", directory=tmp_path)
    assert first.changes() == ["the set has no lock"]
    first.write_lock(freeze_on=date(2026, 12, 23))
    assert first.changes() == []
    path = tmp_path / "v9/motor-latch/task.yaml"
    path.write_text(path.read_text().replace("within 0.3 s", "within 0.4 s"))
    changed = TaskSet("v9", directory=tmp_path)
    assert changed.changes() == ["motor-latch: changed"]
    with pytest.raises(TaskError, match="frozen"):
        changed.write_lock()
