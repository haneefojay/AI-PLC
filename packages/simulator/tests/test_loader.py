"""Loading plant definitions: schema, models, semantic rules and the version hash."""

from __future__ import annotations

import copy
from pathlib import Path
from typing import Any

import pytest
import yaml

from aiplc_simulator.loader import (
    PlantDefinitionError,
    load_plant,
    load_plant_document,
    version_hash,
)
from aiplc_simulator.model import PassiveItem

ROOT = Path(__file__).parents[3]
EXAMPLES = ROOT / "schemas" / "examples" / "plant"


def example(name: str = "valid-tank.yaml") -> dict[str, Any]:
    return yaml.safe_load((EXAMPLES / name).read_text(encoding="utf-8"))


def problems_of(document: dict[str, Any]) -> list[str]:
    with pytest.raises(PlantDefinitionError) as raised:
        load_plant_document(document)
    return raised.value.problems


def io(document: dict[str, Any], tag: str) -> dict[str, Any]:
    return next(point for point in document["io"] if point["tag"] == tag)


@pytest.mark.parametrize("name", ["valid-minimal.yaml", "valid-settling.yaml", "valid-tank.yaml"])
def test_valid_examples_load(name: str) -> None:
    plant = load_plant_document(example(name))
    assert plant.version.startswith("sha256:")
    assert set(plant.assertions) == {a.id for a in plant.spec.assertions}


@pytest.mark.parametrize("plant_dir", sorted((ROOT / "plants").glob("*/plant.yaml")))
def test_reference_plants_load(plant_dir: Path) -> None:
    plant = load_plant(plant_dir, allow_rig_times=True)
    assert plant.spec.reference is not None
    assert plant.directory == plant_dir.parent


def test_derived_io_locations() -> None:
    spec = load_plant_document(example()).spec
    assert spec.io_point("START_PB").iec_location == "%IX0.0"
    assert spec.io_point("LS_LOW").iec_location == "%IX0.3"
    assert spec.io_point("LEVEL").iec_location == "%IW0"
    assert spec.io_point("ALARM").iec_location == "%QX0.2"
    assert [p.tag for p in spec.operator_inputs()] == ["START_PB", "ESTOP"]
    assert [p.tag for p in spec.actuators] == ["INLET", "DRAIN"]


def test_schema_errors_come_first_and_name_the_field() -> None:
    document = example()
    document["scenarios"][0]["duration_s"] = 500
    problems = problems_of(document)
    assert any(p.startswith("scenarios/0/duration_s") for p in problems)


PASSIVE: dict[str, Any] = {
    "passive": True,
    "id": "FILTER",
    "symbol": "filter_column",
    "x": 10,
    "y": 10,
    "label": "Filter, not simulated",
}


def test_a_passive_item_is_drawn_and_nothing_else() -> None:
    document = example()
    document["diagram"]["items"].append(PASSIVE)
    document["diagram"]["links"].append({"from": "T1", "to": "FILTER", "kind": "pipe"})
    plant = load_plant_document(document)
    assert plant.spec.diagram is not None
    assert isinstance(plant.spec.diagram.items[-1], PassiveItem)
    # Nothing the simulation or the checks read knows it.
    without = plant.spec.model_dump(exclude={"diagram"})
    assert "FILTER" not in str(without)
    assert without == load_plant_document(example()).spec.model_dump(exclude={"diagram"})


@pytest.mark.parametrize(
    "change",
    [
        {"ref": "T1"},
        {"tag": "LS1"},
        {"component": "T1"},
        {"state": "running"},
        {"bind": {"output": "LS1"}},
        {"symbol": "tank"},
        {"passive": False},
        {"label": None},
        {"id": None},
    ],
    ids=lambda change: next(iter(change)),
)
def test_a_passive_item_cannot_be_given_a_meaning(change: dict[str, Any]) -> None:
    document = example()
    item = {k: v for k, v in (PASSIVE | change).items() if v is not None}
    document["diagram"]["items"].append(item)
    assert any(p.startswith("diagram/items/") for p in problems_of(document))


def test_a_passive_symbol_needs_the_flag() -> None:
    document = example()
    document["diagram"]["items"][0]["symbol"] = "filter_column"
    assert any(p.startswith("diagram/items/0/symbol") for p in problems_of(document))


def test_the_hash_ignores_formatting_but_not_content() -> None:
    document = example()
    reformatted = yaml.safe_load(yaml.safe_dump(document, default_flow_style=True))
    assert version_hash(document) == version_hash(reformatted)
    changed = copy.deepcopy(document)
    changed["scenarios"][0]["duration_s"] = 41
    assert version_hash(changed) != version_hash(document)


def test_directory_name_must_match_the_id(tmp_path: Path) -> None:
    plant_dir = tmp_path / "other-name"
    plant_dir.mkdir()
    (plant_dir / "plant.yaml").write_text(yaml.safe_dump(example()), encoding="utf-8")
    with pytest.raises(PlantDefinitionError, match="directory name"):
        load_plant(plant_dir / "plant.yaml")


def test_invalid_yaml_is_reported(tmp_path: Path) -> None:
    (tmp_path / "plant.yaml").write_text("io: [unclosed", encoding="utf-8")
    with pytest.raises(PlantDefinitionError, match="not valid YAML"):
        load_plant(tmp_path / "plant.yaml")


def _mutate(change: str) -> dict[str, Any]:
    document = example()
    match change:
        case "duplicate tag":
            document["io"].append({**io(document, "START_PB"), "address": 9})
        case "duplicate address":
            io(document, "LS_LOW")["address"] = 2
        case "component id is a tag":
            document["components"][0]["id"] = "START_PB"
        case "no estop":
            del io(document, "ESTOP")["role"]
            del io(document, "ESTOP")["active"]
        case "bind unknown tag":
            document["components"][1]["bind"]["command"] = "NOPE"
        case "bind wrong direction":
            document["components"][1]["bind"]["command"] = "START_PB"
        case "input driven twice":
            document["components"][4]["bind"]["output"] = "LS_HIGH"
        case "binds the estop":
            document["components"][3]["bind"]["output"] = "ESTOP"
        case "tank ref is not a tank":
            document["components"][1]["params"]["tank"] = "P1"
        case "sensor without scale":
            del io(document, "LEVEL")["scale"]
        case "initial above capacity":
            document["components"][0]["params"]["initial_l"] = 500
        case "interlock on input":
            document["interlocks"][0]["outputs"] = ["INLET", "START_PB"]
        case "stuck operator input":
            document["faults"][0]["target"] = "START_PB"
        case "stuck value type":
            document["faults"][0]["value"] = 3
        case "failure on bool":
            document["faults"][1]["target"] = "LS_HIGH"
        case "jam a tank":
            document["faults"][2]["target"] = "T1"
        case "estop in startup":
            document["faults"][3]["at_s"] = 1
        case "unknown fault":
            document["scenarios"][0]["faults"] = ["nope"]
        case "fault outside scenario":
            document["scenarios"][0]["faults"] = ["estop-press"]
            document["scenarios"][0]["duration_s"] = 9
        case "action on plant input":
            document["scenarios"][0]["actions"] = [{"at_s": 3, "press": "LS_HIGH"}]
        case "set value type":
            document["scenarios"][0]["actions"] = [{"at_s": 3, "set": "START_PB", "value": 4}]
        case "action in startup":
            document["scenarios"][0]["actions"] = [{"at_s": 1, "press": "START_PB"}]
        case "actions out of order":
            document["scenarios"][0]["actions"] = [
                {"at_s": 5, "press": "START_PB"},
                {"at_s": 3, "press": "START_PB"},
            ]
        case "assertion syntax":
            document["assertions"][0]["expression"] = "never(T1.overflow"
        case "assertion unknown signal":
            document["assertions"][0]["expression"] = "never(T1.flood)"
        case "assertion unknown scenario":
            document["assertions"][1]["scenarios"] = ["nope"]
        case "duplicate assertion":
            document["assertions"][1]["id"] = "A1"
        case "diagram unknown ref":
            document["diagram"]["items"][0]["ref"] = "NOPE"
        case "passive id is a tag":
            document["diagram"]["items"].append(PASSIVE | {"id": "ESTOP"})
        case "passive id is a component":
            document["diagram"]["items"].append(PASSIVE | {"id": "T1"})
        case "passive twice":
            document["diagram"]["items"] += [PASSIVE, PASSIVE]
        case "signal to a passive item":
            document["diagram"]["items"].append(PASSIVE)
            document["diagram"]["links"].append({"from": "T1", "to": "FILTER", "kind": "signal"})
        case "diagram bad link":
            document["diagram"]["links"][0]["to"] = "ESTOP"
        case _:
            raise AssertionError(change)
    return document


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ("duplicate tag", "tags must be unique"),
        ("duplicate address", "is taken by"),
        ("component id is a tag", "is also an I/O tag"),
        ("no estop", "role: estop"),
        ("bind unknown tag", "unknown tag 'NOPE'"),
        ("bind wrong direction", "must be a BOOL output"),
        ("input driven twice", "already bound"),
        ("binds the estop", "only the operator drives"),
        ("tank ref is not a tank", "is not a tank"),
        ("sensor without scale", "needs a scale"),
        ("initial above capacity", "initial_l exceeds"),
        ("interlock on input", "is not an output"),
        ("stuck operator input", "is not a plant input"),
        ("stuck value type", "does not match"),
        ("failure on bool", "needs an INT input"),
        ("jam a tank", "motor, pump, valve or air pump"),
        ("estop in startup", "start-up window"),
        ("unknown fault", "unknown fault"),
        ("fault outside scenario", "does not fit"),
        ("action on plant input", "is not an operator input"),
        ("set value type", "does not match"),
        ("action in startup", "[startup_s, duration_s)"),
        ("actions out of order", "time order"),
        ("assertion syntax", "expected ')'"),
        ("assertion unknown signal", "unknown signal 'T1.flood'"),
        ("assertion unknown scenario", "unknown scenario"),
        ("duplicate assertion", "duplicate or reserved"),
        ("diagram unknown ref", "unknown ref"),
        ("diagram bad link", "joins unknown items"),
        ("passive id is a tag", "is a tag or a component"),
        ("passive id is a component", "is a tag or a component"),
        ("passive twice", "each passive id appears once"),
        ("signal to a passive item", "only a pipe joins a passive item"),
    ],
)
def test_semantic_rules(change: str, expected: str) -> None:
    problems = problems_of(_mutate(change))
    assert any(expected in problem for problem in problems), problems


def test_v2_jam_target_error_lists_sensor_drives() -> None:
    document = dict(_mutate("jam a tank"), version=2)
    document.pop("reference", None)
    assert any("conveyor, heater or counter sensor" in error for error in problems_of(document))


def test_known_bad_must_name_an_applicable_check(tmp_path: Path) -> None:
    document = example("valid-minimal.yaml")
    document["reference"] = {
        "golden": "golden.st",
        "known_bad": [
            {"file": "bad.st", "description": "x", "scenario": "normal", "fails": "SR-INTERLOCK-1"}
        ],
    }
    problems = problems_of(document)
    assert any("does not apply" in p for p in problems)


def test_reference_files_must_exist(tmp_path: Path) -> None:
    document = example("valid-minimal.yaml")
    document["reference"] = {"golden": "golden.st"}
    with pytest.raises(PlantDefinitionError, match=r"golden\.st is missing"):
        load_plant_document(document, directory=tmp_path)
    (tmp_path / "golden.st").write_text("PROGRAM p END_PROGRAM", encoding="utf-8")
    assert load_plant_document(document, directory=tmp_path).spec.reference is not None


def _settling(change: str) -> dict[str, Any]:
    """The settling example with one mistake (rules added in B7)."""
    document = example("valid-settling.yaml")
    params = {c["id"]: c["params"] for c in document["components"]}
    start = document["scenarios"][1]["initial"]
    match change:
        case "active on a plant input":
            io(document, "T2_HIGH")["active"] = "low"
        case "pump into itself":
            params["P1"]["into"] = "T1"
        case "pump into a pump":
            params["P1"]["into"] = "AP1"
        case "drain from a pump":
            params["V1"]["from"] = "P1"
        case "aerate a plain tank":
            params["AP1"]["tank"] = "T1"
        case "turbidity of a plain tank":
            params["TU1"]["tank"] = "T1"
        case "turbidity without scale":
            del io(document, "TURBIDITY")["scale"]
        case "hysteresis below empty":
            params["LSH"].update(at_pct=4)
        case "settling tank overfilled":
            params["T2"]["initial_l"] = 11
        case "start value of a plant input":
            start["inputs"] = {"T2_HIGH": True}
        case "start value type":
            start["inputs"] = {"MODE_SEL": 1}
        case "start level of a pump":
            start["levels_l"] = {"P1": 1}
        case "start level too high":
            start["levels_l"] = {"T1": 11}
        case _:
            raise AssertionError(change)
    return document


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ("active on a plant input", "active belongs to a BOOL input the operator drives"),
        ("pump into itself", "must be another tank"),
        ("pump into a pump", "params/into: 'AP1' is not a tank"),
        ("drain from a pump", "params/from: 'P1' is not a tank"),
        ("aerate a plain tank", "is not a settling tank"),
        ("turbidity of a plain tank", "is not a settling tank"),
        ("turbidity without scale", "needs a scale"),
        ("hysteresis below empty", "hysteresis band"),
        ("settling tank overfilled", "initial_l exceeds"),
        ("start value of a plant input", "initial/inputs: 'T2_HIGH' is not an operator input"),
        ("start value type", "initial/inputs: value does not match"),
        ("start level of a pump", "initial/levels_l: 'P1' is not a tank"),
        ("start level too high", "T1 cannot hold 11 L"),
    ],
)
def test_semantic_rules_added_in_b7(change: str, expected: str) -> None:
    problems = problems_of(_settling(change))
    assert any(expected in problem for problem in problems), problems


def test_the_turbidity_register_is_a_plant_input() -> None:
    spec = load_plant_document(example("valid-settling.yaml")).spec
    assert spec.driven_inputs() == {"T2_HIGH": "LSH", "TURBIDITY": "TU1"}
    assert [p.tag for p in spec.operator_inputs()] == ["START_PB", "STOP_PB", "ESTOP", "MODE_SEL"]
