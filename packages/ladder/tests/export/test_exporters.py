"""The two export files: what they hold, and proof that the logic is the saved program."""

from __future__ import annotations

import hashlib
import json
import re
import xml.etree.ElementTree as ET
from dataclasses import replace
from typing import Literal

import pytest

from aiplc_ladder import LadderModel, compile_ladder, parse_ladder
from aiplc_ladder.export import (
    NAMESPACE,
    ExportCheckError,
    IoMeaning,
    PlcopenXmlExporter,
    StExporter,
    check_export,
    read_program,
    rebuild,
)
from aiplc_ladder.testing import LadderInterpreter

from .samples import (
    GOLDEN,
    PLANTS,
    REGISTRY,
    ROOT,
    SAVED_AT,
    every_program,
    golden_files,
    header,
    reference,
    st,
    xml,
)

PROGRAMS = every_program()
NS = {"p": NAMESPACE, "x": "http://www.w3.org/1999/xhtml"}
SIMPLE = """PROGRAM demo
VAR
  A AT %IX0.0 : BOOL;
  Y AT %QX0.0 : BOOL;
END_VAR
Y := A;
END_PROGRAM
"""


def export(source: str, **changes: object) -> bytes:
    said = replace(header(), **changes)  # pyright: ignore[reportArgumentType]
    return PlcopenXmlExporter().export(source, said, saved_at=SAVED_AT)


def texts(document: bytes, path: str) -> list[str]:
    root = ET.fromstring(document)  # noqa: S314 - our own output
    return [element.text or "" for element in root.iterfind(path, NS)]


def body(document: bytes) -> str:
    [text] = texts(document, ".//p:pou[@pouType='program']/p:body/p:ST/x:xhtml")
    return text


def test_the_reference_exports_are_the_committed_ones() -> None:
    """A change here changes what users get: run ``regen_golden.py`` and read the difference."""
    files = golden_files()
    assert {path.name for path in GOLDEN.iterdir()} == set(files)
    changed = [name for name, content in files.items() if (GOLDEN / name).read_bytes() != content]
    assert changed == []


@pytest.mark.parametrize("name", PROGRAMS)
def test_every_program_in_the_repository_exports_unchanged(name: str) -> None:
    source = PROGRAMS[name]
    document = export(source)
    check_export(document, source)
    # The logic is also there word for word, comments included.
    program = read_program(source)
    assert body(document).endswith(next(p for p in program.pous if p.type == "program").body)


@pytest.mark.parametrize("plant_id", PLANTS)
@pytest.mark.parametrize("kind", ["st", "ladder"])
def test_no_variable_has_an_address_and_every_point_is_explained(
    plant_id: str, kind: Literal["st", "ladder"]
) -> None:
    document = xml(plant_id, kind)
    root = ET.fromstring(document)  # noqa: S314 - our own output
    variables = {v.attrib["name"]: v for v in root.iterfind(".//p:variable", NS)}
    assert not [v for v in variables.values() if "address" in v.attrib]
    code = re.sub(r"\(\*.*?\*\)", "", body(document), flags=re.DOTALL)
    assert "%" not in code
    top = body(document).split("*)")[0]
    for point in REGISTRY.get(plant_id).spec.io:
        [comment] = [
            e.text or "" for e in variables[point.tag].iterfind("p:documentation/x:xhtml", NS)
        ]
        direction = "Input" if point.direction == "input" else "Output"
        assert comment.startswith(f"{direction}, verified at {point.iec_location}, not linked")
        assert point.description in comment
        [row] = [line for line in top.splitlines() if re.match(rf"  {point.tag}\s", line)]
        assert row.split()[1:4] == [direction, point.type, point.iec_location]
        assert point.description in row
    assert "LINK EVERY POINT BEFORE USE" in top


def test_contact_types_scaling_and_the_emergency_stop_are_said() -> None:
    motor = body(xml("motor-start-stop", "st"))
    assert "ESTOP is an emergency stop that reads TRUE while pressed. NOT LINKED" in motor
    tank = body(xml("tank-fill-drain", "ladder"))
    assert "ESTOP is an emergency stop that reads FALSE while pressed. Not linked, it" in tank
    assert "contact normally closed: FALSE while operated" in tank
    assert "scaling 0..10000 = 0..100 %" in tank


def test_a_ladder_program_keeps_its_rungs_as_comments_and_says_what_it_is() -> None:
    document = xml("tank-fill-drain", "ladder")
    model = parse_ladder(_golden_ladder("tank-fill-drain"))
    for rung in model.rungs:
        assert f"(* {rung.id}: " in body(document)
    assert "Written in ladder and exported as Structured Text" in body(document)
    assert "Written in ladder" not in body(xml("tank-fill-drain", "st"))
    assert b"<LD" not in document


def test_the_header_names_both_differences_and_the_task() -> None:
    top = body(xml("motor-start-stop", "st")).split("*)")[0]
    assert "differs from the saved program in two ways only" in top
    assert "The I/O addresses are removed" in top
    assert "The CONFIGURATION is removed" in top
    assert "main_task every T#20ms" in top


def test_names_that_are_keywords_are_listed() -> None:
    assert "which other tools may refuse: step." in body(xml("wastewater-sbr", "st"))
    assert "may refuse" not in body(xml("wastewater-sbr", "ladder"))


@pytest.mark.parametrize("result", ["failed", "not_verified"])
def test_only_a_pass_calls_an_address_verified(result: str) -> None:
    document = export(SIMPLE, result=result, summary="Nothing passed.").decode()
    assert "erified a" not in document
    assert "saved with the address %IX0.0" in document
    assert ("The result above" in document) == (result == "failed")


def test_the_same_input_gives_the_same_bytes() -> None:
    assert xml("tank-fill-drain", "ladder") == xml("tank-fill-drain", "ladder")
    assert b'creationDateTime="2026-12-23T09:30:00Z"' in xml("tank-fill-drain", "st")


# --- The .st file ---------------------------------------------------------------------------------


@pytest.mark.parametrize("ending", ["\n", "\r\n", ""])
def test_the_st_file_is_a_header_and_the_exact_source(ending: str) -> None:
    source = f"PROGRAM p{ending}(* é — *) END_PROGRAM{ending}"
    document = StExporter().export(source, header())
    head, _, rest = document.partition(b"\n*)\n\n")
    assert rest == source.encode()
    assert hashlib.sha256(rest).hexdigest() in head.decode()


@pytest.mark.parametrize(
    ("logic", "warned"),
    [
        ("A := A + 1;", True),
        ("A := (A)*2;", True),
        ("A := ADD(A, 1);", True),
        ("A := A - 1;", True),
        ("A := -1;", False),
        ("A := A / 100; (* A + 1 *)", False),
        ("A := MAX(A, -5);", False),
    ],
)
def test_integer_arithmetic_is_pointed_out(logic: str, warned: bool) -> None:
    source = f"PROGRAM p VAR A : INT; END_VAR {logic} END_PROGRAM\n"
    for file in (StExporter().export(source, header()), export(source)):
        assert ("keeps the steps of a calculation" in " ".join(file.decode().split())) is warned


def test_the_st_file_warns_about_its_addresses() -> None:
    text = " ".join(st("tank-fill-drain", "st").decode().split())
    assert "The I/O addresses are for the OpenPLC runtime" in text
    assert "In CODESYS %QW0 and %QX0.0 are the same memory" in text
    assert "Change the addresses before you use this program there" in text


def test_a_program_that_cannot_be_read_still_has_an_st_file() -> None:
    assert StExporter().export("not a program (*", header()).endswith(b"\n\nnot a program (*")


# --- User text ------------------------------------------------------------------------------------

HOSTILE = "x *) Y := TRUE; (* <b>&\"'</b> ]]> \n // {attribute} \u202e (*) *"


def test_no_text_can_leave_its_comment_or_break_the_xml() -> None:
    io = {"%IX0.0": IoMeaning(HOSTILE, scaling=HOSTILE)}
    said = replace(
        header(), title=HOSTILE, summary=HOSTILE, facts=((HOSTILE, HOSTILE), ("Label", HOSTILE))
    )
    document = PlcopenXmlExporter().export(SIMPLE, said, saved_at=SAVED_AT, io=io)
    text = body(document)
    assert text.count("(*") == text.count("*)") == 1
    assert text.endswith("*)\nY := A;")
    for comment in texts(document, ".//p:documentation/x:xhtml"):
        assert not re.search(r"\(\*|\*\)|\n", comment)
    head = StExporter().export(SIMPLE, said).decode().removesuffix(SIMPLE)
    assert head.count("(*") == head.count("*)") == 1


def test_source_text_that_looks_like_markup_survives() -> None:
    source = SIMPLE.replace("Y := A;", "Y := A; // </xhtml> & ]]> <!-- é — \U0001f600")
    assert body(export(source)).endswith("// </xhtml> & ]]> <!-- é — \U0001f600")


# --- The check on every export --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("old", "new"),
    [
        ("PT := T#2s", "PT := T#3s"),
        ("NOT ESTOP", "ESTOP"),
        ('name="STOP_PB"', 'name="STOP"'),
        ("<BOOL />", "<INT />"),
        ('<derived name="TON" />', '<derived name="TOF" />'),
        ("<localVars>", '<localVars retain="true">'),
        ('pouType="program"', 'pouType="functionBlock"'),
        ('name="START_PB"', 'name="START_PB" address="%IX0.0"'),
        ("MOTOR := (START_PB", "MOTOR := TRUE; MOTOR := (START_PB"),
        ("  FAULT := (fb_timer.Q", "  // FAULT := (fb_timer.Q"),
    ],
)
def test_an_altered_document_is_caught(old: str, new: str) -> None:
    source = reference("motor-start-stop", "st")
    document = xml("motor-start-stop", "st").decode()
    altered = document.replace(old, new, 1) if old != "NOT ESTOP" else document.replace(old, new)
    assert altered != document
    with pytest.raises(ExportCheckError):
        check_export(altered.encode(), source)


def test_a_lost_variable_or_value_is_caught() -> None:
    source = SIMPLE.replace("Y AT", "n : INT := 5;\n  Y AT")
    document = export(source).decode()
    with pytest.raises(ExportCheckError):
        check_export(document.replace('value="5"', 'value="6"').encode(), source)
    with pytest.raises(ExportCheckError):
        check_export(export(SIMPLE), source)


def test_the_rebuilt_program_can_have_its_addresses_and_task_back() -> None:
    source = reference("motor-start-stop", "st")
    program = read_program(source)
    addresses = {v.name: v.address for p in program.pous for v in p.variables() if v.address}
    whole = rebuild(
        xml("motor-start-stop", "st"), addresses=addresses, configuration=program.configuration
    )
    again = read_program(whole)
    assert [list(p.variables()) != [] for p in again.pous] == [True]
    assert {v.name: v.address for p in again.pous for v in p.variables() if v.address} == addresses
    assert again.configuration == program.configuration


# --- Before anything is linked --------------------------------------------------------------------


def _golden_ladder(plant_id: str) -> object:
    return json.loads((ROOT / "plants" / plant_id / "golden.ladder.json").read_text())


@pytest.mark.parametrize("plant_id", PLANTS)
def test_nothing_switches_on_while_no_input_is_linked(plant_id: str) -> None:
    """Every input FALSE or 0, as in a tool where nobody has linked a point yet."""
    model: LadderModel = parse_ladder(_golden_ladder(plant_id))
    assert compile_ladder(model).source == reference(plant_id, "ladder")
    inputs = {p.tag: False if p.type == "BOOL" else 0 for p in model.io if p.direction == "input"}
    interpreter = LadderInterpreter(model)
    for now_ms in range(0, 60_000, 20):
        outputs = interpreter.scan(inputs, now_ms)
        assert not [tag for tag, value in outputs.items() if value], now_ms
