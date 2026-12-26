"""Benchmark task sets (docs/specs/benchmark.md): loading, building and locking.

A task is built into two plant documents, a visible one and a held-out one, and into the
specification the model is given. Only the visible part reaches the specification and the visible
document; a run of one never holds anything of the other.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from functools import cached_property
from pathlib import Path
from typing import Any, cast

import yaml
from jsonschema import Draft202012Validator

from aiplc_agent.engine import ROOT, ladder_io, program_name
from aiplc_core.modules.agent import specification_bench
from aiplc_ladder import LadderModel, parse_ladder, validate
from aiplc_simulator.composer import PlantComposer
from aiplc_simulator.loader import Plant, load_plant_document, version_hash
from aiplc_simulator.registry import PlantRegistry

TASKS_DIR = ROOT / "benchmark/tasks"
CURRENT_SET = "v2"
HELD_OUT_SUFFIX = "-held-out"
SCHEMA_PATH = ROOT / "schemas/benchmark-task.schema.json"
#: What a specification keeps of a scenario; it has no field for how a scenario starts.
SPEC_SCENARIO_FIELDS = ("id", "description", "duration_s", "faults", "actions")


class TaskError(ValueError):
    """A task or a task set that breaks a rule of the spec."""


@dataclass(frozen=True)
class Task:
    id: str
    title: str
    level: int
    plant: str
    verification_method: str
    description: tuple[str, ...]
    #: Check id → the requirements (numbered from 1) and I/O points it follows from.
    sources: dict[str, dict[str, list[Any]]]
    visible: Plant
    held_out: Plant
    #: The confirmed specification, exactly as the agent and the baseline receive it.
    spec: dict[str, Any]
    passing: LadderModel
    failing: LadderModel
    failing_scenario: str
    failing_check: str

    @property
    def sha256(self) -> str:
        """The hash of all that a result depends on. The programs and ``from`` are not measured."""
        return version_hash(
            {
                **(
                    {
                        "method": self.verification_method,
                        "plant": self.plant,
                        "difficulty": self.level,
                    }
                    if self.verification_method != "reference_plant"
                    else {}
                ),
                "spec": self.spec,
                "visible": self.visible.document,
                "held_out": self.held_out.document,
            }
        )

    @property
    def io_tags(self) -> set[str]:
        return {point.tag for point in self.visible.spec.io}


def _ladder(path: Path, spec: dict[str, Any]) -> LadderModel:
    """The task's program with the task's I/O map; the file holds only what a model would write."""
    if not path.is_file():
        raise TaskError(f"{path}: no such file")
    given = json.loads(path.read_text(encoding="utf-8"))
    if set(given) != {"variables", "rungs"}:
        raise TaskError(f"{path}: a program holds only variables and rungs")
    io = ladder_io(spec["io"])
    model = parse_ladder(
        {
            "version": 1,
            "name": program_name(io),
            "io": [p.model_dump(mode="json") for p in io],
            **given,
        }
    )
    problems = validate(model)
    if problems:
        raise TaskError(f"{path}: {problems[0].message} ({problems[0].path})")
    return model


def _merged(base: list[dict[str, Any]], changes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """``base`` with ``changes`` replacing components by id, and the new ones at the end."""
    found = {component["id"]: component for component in base}
    found.update({component["id"]: component for component in changes})
    return list(found.values())


def load_task(directory: Path, plants: PlantRegistry) -> Task:
    path = directory / "task.yaml"
    document: Any = yaml.safe_load(path.read_text(encoding="utf-8"))
    schema = Draft202012Validator(json.loads(SCHEMA_PATH.read_text(encoding="utf-8")))
    errors = list(schema.iter_errors(document))  # pyright: ignore[reportUnknownMemberType]
    if errors:
        where = "/".join(str(p) for p in errors[0].path)
        raise TaskError(f"{path}: {where}: {errors[0].message}")
    task = cast(dict[str, Any], document)
    if task["id"] != directory.name:
        raise TaskError(f"{path}: the id must equal the folder's name")

    method = task.get("verification_method", "reference_plant")
    if method == "reference_plant":
        plant = plants.get(task["plant"])
        if plant.rig_times:
            raise TaskError(f"{path}: a benchmark task never uses a plant with real process times")
        base = cast(dict[str, Any], plant.document)
    else:
        base = task
        if method == "composed_plant" and not task.get("components"):
            raise TaskError(f"{path}: a composition needs components")
        if task["visible"].get("faults") or (method == "specification" and task.get("components")):
            raise TaskError(f"{path}: the product builds the visible bench and its faults")
    visible, hidden = task["visible"], task["held_out"]
    shown = [s["id"] for s in visible["scenarios"]]
    secret = hidden["scenario"]["id"]
    if secret in shown:
        raise TaskError(f"{path}: the held-out scenario needs an id of its own")

    common: dict[str, Any] = {
        "version": 1,
        "description": task["title"],
        **({"timing": base["timing"]} if method == "reference_plant" else {}),
        "io": base["io"],
        "components": _merged(base["components"], task.get("components", []))
        if method == "reference_plant"
        else [],
        "interlocks": base.get("interlocks", []),
    }
    checks: list[dict[str, Any]] = []
    held_out_checks: list[dict[str, Any]] = []
    sources: dict[str, dict[str, list[Any]]] = {}
    tags = {point["tag"] for point in base["io"]}
    for check in task["checks"]:
        name, limited = check["id"], check.get("scenarios")
        if name in sources:
            raise TaskError(f"{path}: {name}: used twice")
        source = check["from"]
        if max(source["requirements"]) > len(task["description"]):
            raise TaskError(f"{path}: {name}: there is no such requirement")
        if set(source.get("io", [])) - tags:
            raise TaskError(f"{path}: {name}: there is no such I/O point")
        sources[name] = source
        kept = {key: check[key] for key in ("id", "text", "expression")}
        if limited is None:
            checks.append(kept)
            held_out_checks.append(kept)
            continue
        if set(limited) - {*shown, secret}:
            raise TaskError(f"{path}: {name}: there is no such scenario")
        seen = [s for s in shown if s in limited]
        if not seen:
            raise TaskError(f"{path}: {name}: the check applies only to the held-out scenario")
        checks.append(kept if seen == shown else {**kept, "scenarios": seen})
        if secret in limited:
            held_out_checks.append(kept)

    def build(name: str, title: str, **part: Any) -> Plant:
        return load_plant_document({**common, "id": name, "name": title, **part}, source=str(path))

    spec: dict[str, Any] = {
        "version": 1,
        "io": base["io"],
        "interlocks": common["interlocks"],
        "steps": task["description"],
        "scenarios": [
            {key: s[key] for key in SPEC_SCENARIO_FIELDS if key in s} for s in visible["scenarios"]
        ],
        "assertions": checks,
        "timers": [],
        "assumptions": [],
        "open_questions": [],
    }
    if method == "reference_plant":
        visible_plant = build(
            task["id"],
            task["title"],
            faults=visible.get("faults", []),
            scenarios=visible["scenarios"],
            assertions=checks,
        )
    else:
        bench = specification_bench(spec)
        visible_plant = (
            PlantComposer.compose(bench, task["id"], task["components"])
            if method == "composed_plant"
            else load_plant_document({**bench.document, "id": task["id"]}, source=str(path))
        )
        # Keep the identical physics but only the novel scenario, without extra exercises.
        common = dict(visible_plant.document)
        if secret in {s.id for s in visible_plant.spec.scenarios}:
            raise TaskError(f"{path}: held-out id collides with a derived scenario")
    held_out_plant = build(
        task["id"] + HELD_OUT_SUFFIX,
        task["title"] + " (held out)",
        faults=hidden.get("faults", []),
        scenarios=[hidden["scenario"]],
        assertions=held_out_checks,
    )
    programs = task["programs"]
    failing = programs["failing"]
    if failing["scenario"] not in shown:
        raise TaskError(f"{path}: the failing program needs a visible scenario")
    return Task(
        id=task["id"],
        title=task["title"],
        level=task["level"],
        plant=task["plant"],
        verification_method=method,
        description=tuple(task["description"]),
        sources=sources,
        visible=visible_plant,
        held_out=held_out_plant,
        spec=spec,
        passing=_ladder(directory / programs["passing"], spec),
        failing=_ladder(directory / failing["file"], spec),
        failing_scenario=failing["scenario"],
        failing_check=failing["fails"],
    )


@dataclass(frozen=True)
class Lock:
    """The hashes a set was locked with. A frozen set has been used, or may be, for a paid run."""

    tasks: dict[str, str]
    sha256: str
    frozen_on: date | None

    @staticmethod
    def of(tasks: Iterable[Task], frozen_on: date | None = None) -> Lock:
        hashes = {task.id: task.sha256 for task in tasks}
        return Lock(tasks=hashes, sha256=version_hash(hashes), frozen_on=frozen_on)


class TaskSet:
    """One version of the tasks, in order of difficulty."""

    def __init__(
        self,
        version: str = CURRENT_SET,
        *,
        directory: Path | None = None,
        plants: PlantRegistry | None = None,
    ) -> None:
        self.version = version
        self.directory = (directory or TASKS_DIR) / version
        self._plants = plants or PlantRegistry(ROOT / "plants")

    def contains(self, task_id: str) -> bool:
        """Avoid loading benchmark programs on ordinary scripted product requests."""
        return (self.directory / task_id / "task.yaml").is_file() or (
            self.version == "v2"
            and (self.directory.parent / "v1" / task_id / "task.yaml").is_file()
        )

    @cached_property
    def tasks(self) -> tuple[Task, ...]:
        found = [
            load_task(path.parent, self._plants) for path in self.directory.glob("*/task.yaml")
        ]
        # Keep a single source for the ten shared definitions. Each set locks its own hashes.
        if self.version == "v2":
            found.extend(TaskSet("v1", directory=self.directory.parent, plants=self._plants).tasks)
        if len({task.id for task in found}) != len(found):
            raise TaskError("Task ids must be unique within the expanded set")
        if not found:
            raise TaskError(f"{self.directory}: no tasks")
        return tuple(sorted(found, key=lambda task: (task.level, task.plant, task.id)))

    def get(self, task_id: str) -> Task:
        for task in self.tasks:
            if task.id == task_id:
                return task
        raise TaskError(f"There is no task {task_id!r} in {self.version}.")

    @property
    def lock_path(self) -> Path:
        return self.directory / "lock.json"

    @cached_property
    def lock(self) -> Lock | None:
        if not self.lock_path.is_file():
            return None
        data = json.loads(self.lock_path.read_text(encoding="utf-8"))
        frozen = data["frozen_on"]
        return Lock(
            tasks=data["tasks"],
            sha256=data["sha256"],
            frozen_on=date.fromisoformat(frozen) if frozen else None,
        )

    def changes(self) -> list[str]:
        """How the tasks differ from their lock; empty when they are what was locked."""
        if self.lock is None:
            return ["the set has no lock"]
        now = Lock.of(self.tasks)
        ids = sorted(now.tasks.keys() | self.lock.tasks.keys())
        found = [
            f"{task}: "
            + (
                "new"
                if task not in self.lock.tasks
                else "removed"
                if task not in now.tasks
                else "changed"
            )
            for task in ids
            if now.tasks.get(task) != self.lock.tasks.get(task)
        ]
        if not found and now.sha256 != self.lock.sha256:
            found.append("the hash of the set does not match its tasks")
        return found

    def write_lock(self, *, freeze_on: date | None = None) -> Lock:
        """Lock the tasks as they are. A frozen set never changes: its results depend on it."""
        old = self.lock
        if old is not None and old.frozen_on is not None:
            if self.changes():
                raise TaskError(f"{self.version} is frozen. Put changed tasks in a new set.")
            return old
        lock = Lock.of(self.tasks, freeze_on)
        data = {
            "set": self.version,
            "sha256": lock.sha256,
            "frozen_on": freeze_on.isoformat() if freeze_on else None,
            "tasks": lock.tasks,
        }
        self.lock_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        self.__dict__.pop("lock", None)
        return lock
