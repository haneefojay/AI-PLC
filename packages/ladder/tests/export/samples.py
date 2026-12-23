"""The programs and headers that the export tests share."""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from aiplc_core.modules.evaluation import TaskSet
from aiplc_core.modules.exports import io_meanings
from aiplc_ladder import compile_ladder, parse_ladder
from aiplc_ladder.export import ExportHeader, PlcopenXmlExporter, StExporter
from aiplc_simulator.registry import PlantRegistry

ROOT = Path(__file__).parents[4]
GOLDEN = Path(__file__).parent / "golden"
REGISTRY = PlantRegistry(ROOT / "plants")
PLANTS = ("motor-start-stop", "tank-fill-drain", "wastewater-sbr")
SAVED_AT = datetime(2026, 12, 23, 9, 30, tzinfo=UTC)


def source_of(path: Path) -> str:
    text = path.read_text(encoding="utf-8")
    return compile_ladder(parse_ladder(json.loads(text))).source if path.suffix == ".json" else text


def reference(plant_id: str, kind: Literal["st", "ladder"]) -> str:
    name = "golden.ladder.json" if kind == "ladder" else "golden.st"
    return source_of(ROOT / "plants" / plant_id / name)


def every_program() -> dict[str, str]:
    """Every reference, known-bad and benchmark program in the repository, by name."""
    programs = {
        str(path.relative_to(ROOT)): source_of(path)
        for pattern in ("*.st", "*.ladder.json")
        for path in sorted((ROOT / "plants").rglob(pattern))
    }
    for task in TaskSet().tasks:
        for name, model in (("passing", task.passing), ("failing", task.failing)):
            programs[f"{task.id}/{name}"] = compile_ladder(model).source
    return programs


def header(kind: Literal["st", "ladder"] = "st", name: str = "Line") -> ExportHeader:
    return ExportHeader(
        title=f"{name}, version 3",
        draft_label="Draft — requires engineer review",
        summary=f"PASSED. 8 of 8 scenarios passed on the simulated plant {name}.",
        result="passed",
        written_as=kind,
        facts=(("Program", "Version 3"), ("Compiler", "strucpp 1.0.0")),
    )


def xml(plant_id: str, kind: Literal["st", "ladder"]) -> bytes:
    spec = REGISTRY.get(plant_id).spec
    return PlcopenXmlExporter().export(
        reference(plant_id, kind), header(kind, spec.name), saved_at=SAVED_AT, io=io_meanings(spec)
    )


def st(plant_id: str, kind: Literal["st", "ladder"]) -> bytes:
    name = REGISTRY.get(plant_id).spec.name
    return StExporter().export(reference(plant_id, kind), header(kind, name))


def golden_files() -> dict[str, bytes]:
    files: dict[str, bytes] = {}
    for plant_id in PLANTS:
        for kind in ("st", "ladder"):
            files[f"{plant_id}.{kind}.plcopen.xml"] = xml(plant_id, kind)
            files[f"{plant_id}.{kind}.st"] = st(plant_id, kind)
    return files


type Values = dict[str, bool | int]


def _values(cell: str) -> Values:
    found = re.findall(r"`(\w+)=(\w+)`", cell)
    assert found or cell == "nothing", cell
    return {tag: value == "TRUE" if value.isalpha() else int(value) for tag, value in found}


def checklist_steps(program: str) -> list[tuple[str, Values, int, Values]]:
    """The rows of a program's simulation table in the CODESYS checklist: number, set, wait in
    seconds, expect."""
    text = (ROOT / "docs/evaluation/codesys-import.md").read_text(encoding="utf-8")
    section = text.split(f"(`{program}`)\n")[1].split("\n#")[0]
    rows = re.findall(r"^\| (\d+) \| (.+) \| (\d+) s \| (.+) \|$", section, flags=re.MULTILINE)
    assert [int(row[0]) for row in rows] == list(range(len(rows)))
    return [(n, _values(given), int(wait), _values(expected)) for n, given, wait, expected in rows]
