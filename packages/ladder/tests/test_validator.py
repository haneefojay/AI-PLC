"""Every problem code has a negative case, and no ST block can hide logic (ADR-0005)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from aiplc_ladder import (
    LadderInvalidError,
    LadderIoPoint,
    LadderTooLargeError,
    parse_ladder,
    validate,
)
from aiplc_ladder.building import (
    Doc,
    coil,
    compare,
    move,
    nc,
    no,
    parallel,
    point,
    rung,
    series,
    st,
    timer,
)
from aiplc_ladder.testing import IO, sample, sample_document

ROOT = Path(__file__).parents[3]
OK = rung(no("A"), coil("Y"), id="ok")
T1 = timer("ton", "T1", 100)
C1 = {"type": "ctu", "name": "C1", "preset": 5, "reset": no("B")}


def found(*rungs: Doc, **changes: Any) -> list[tuple[str, str, str | None]]:
    return [(p.code, p.path, p.rung) for p in validate(sample(*rungs, **changes))]


def test_a_valid_model_has_no_problems() -> None:
    assert found(OK) == []


@pytest.mark.parametrize(
    ("rungs", "expected"),
    [
        ([rung(no("X"), coil("Y"))], [("unknown_name", "rungs[0].logic.tag", "r1")]),
        ([rung(no("T9.Q"), coil("Y"))], [("unknown_name", "rungs[0].logic.tag", "r1")]),
        (
            [rung(series(no("A"), parallel(nc("X"))), coil("Y"))],
            [("unknown_name", "rungs[0].logic.items[1].items[0].tag", "r1")],
        ),
        ([rung(no("LEVEL"), coil("Y"))], [("wrong_type", "rungs[0].logic.tag", "r1")]),
        ([rung(compare("A", ">", 1), coil("Y"))], [("wrong_type", "rungs[0].logic.left", "r1")]),
        (
            [rung(compare("LEVEL", ">", "A"), coil("Y"))],
            [("wrong_type", "rungs[0].logic.right", "r1")],
        ),
        ([rung(no("A"), coil("N"))], [("wrong_type", "rungs[0].outputs[0].tag", "r1")]),
        ([rung(no("A"), move(1, "S1"))], [("wrong_type", "rungs[0].outputs[0].tag", "r1")]),
        ([rung(no("A"), move("S1", "N"))], [("wrong_type", "rungs[0].outputs[0].value", "r1")]),
        (
            [rung(no("A"), block=T1), rung(no("T1"), coil("Y"), id="r2")],
            [("wrong_type", "rungs[1].logic.tag", "r2")],
        ),
        (
            [rung(no("A"), block=C1), rung(compare("C1.ET", ">", 5), coil("Y"), id="r2")],
            [("unknown_name", "rungs[1].logic.left", "r2")],
        ),
        (
            [rung(compare("LEVEL", ">", 40000), coil("Y"))],
            [("bad_value", "rungs[0].logic.right", "r1")],
        ),
        (
            [rung(no("A"), block=T1), rung(compare("T1.ET", ">", "N"), coil("Y"), id="r2")],
            [("bad_value", "rungs[1].logic.right", "r2")],
        ),
        (
            [rung(no("A"), block=T1), rung(compare("T1.ET", ">", -1), coil("Y"), id="r2")],
            [("bad_value", "rungs[1].logic.right", "r2")],
        ),
        (
            [rung(no("A"), block=T1), rung(compare("T1.ET", ">", "WAIT_X"), coil("Y"), id="r2")],
            [("unknown_name", "rungs[1].logic.right", "r2")],
        ),
        (
            [rung(no("A"), coil("Y"), block=timer("ton", "T1", "WAIT_X"))],
            [("unknown_name", "rungs[0].block.preset_ms", "r1")],
        ),
        (
            [rung(no("A"), coil("Y"), block=timer("ton", "T1", "N"))],
            [("wrong_type", "rungs[0].block.preset_ms", "r1")],
        ),
        ([rung(no("A"), coil("B"))], [("input_written", "rungs[0].outputs[0].tag", "r1")]),
        ([rung(no("A"), move(1, "LEVEL"))], [("input_written", "rungs[0].outputs[0].tag", "r1")]),
        ([st("LEVEL := 1;")], [("input_written", "rungs[0].st", "maths")]),
        (
            [rung(no("A"), coil("Y")), rung(no("B"), coil("Y"), id="r2")],
            [("double_coil", "rungs[1].outputs[0].tag", "r2")],
        ),
        (
            [rung(no("A"), coil("Y"), coil("Y"))],
            [("double_coil", "rungs[0].outputs[1].tag", "r1")],
        ),
        (
            [rung(no("A"), coil("Y")), rung(no("B"), coil("Y", "reset"), id="r2")],
            [("mixed_coils", "rungs[1].outputs[0].tag", "r2")],
        ),
        (
            [rung(no("A"), coil("Y", "set"), coil("Y", "reset"))],
            [("mixed_coils", "rungs[0].outputs[1].tag", "r1")],
        ),
        ([rung(no("A"))], [("empty_rung", "rungs[0]", "r1")]),
        ([rung(None, coil("Y"))], [("missing_logic", "rungs[0].logic", "r1")]),
        ([rung(None, block=T1)], [("missing_logic", "rungs[0].logic", "r1")]),
        ([rung(None, move(1, "N"), coil("Y"))], [("missing_logic", "rungs[0].logic", "r1")]),
        (
            [rung(no("A"), block={**C1, "reset": no("X")})],
            [("unknown_name", "rungs[0].block.reset.tag", "r1")],
        ),
        (
            [rung(no("A"), block={"type": "ctd", "name": "C1", "preset": 1, "load": no("X")})],
            [("unknown_name", "rungs[0].block.load.tag", "r1")],
        ),
        ([OK, {**rung(no("B"), coil("Z")), "id": "ok"}], [("duplicate_rung", "rungs[1].id", "ok")]),
    ],
)
def test_rung_problems(rungs: list[Doc], expected: list[tuple[str, str, str]]) -> None:
    assert found(*rungs) == expected


def test_a_tag_may_be_set_and_reset_on_different_rungs() -> None:
    assert found(rung(no("A"), coil("Y", "set")), rung(no("B"), coil("Y", "reset"), id="r2")) == []


def test_nesting_and_size_limits() -> None:
    logic = no("A")
    for _ in range(8):
        logic = series(logic, no("B"))
    assert found(rung(logic, coil("Y"))) == []
    code, _, name = found(rung(series(logic, no("B")), coil("Y")))[0]
    assert (code, name) == ("too_deep", "r1")
    wide = parallel(*[series(*[no("A")] * 31)] * 30)
    rungs = [rung(wide, coil(f"S{i}", "set"), id=f"r{i}") for i in (1, 2)]
    assert found(*rungs) == []
    assert found(*rungs, rung(wide, coil("Y"), id="r3")) == [("too_large", "rungs", None)]


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({"io": [*IO, point("MAX", 5)]}, [("reserved_name", "io[8].tag", None)]),
        ({"io": [*IO, point("NAN", 5)]}, [("reserved_name", "io[8].tag", None)]),
        ({"io": [*IO, point("A", 5)]}, [("duplicate_name", "io[8].tag", None)]),
        ({"io": [*IO, point("D", 0)]}, [("duplicate_address", "io[8].address", None)]),
        ({"io": [*IO, point("D", 32, type="INT")]}, [("bad_address", "io[8].address", None)]),
        (
            {"io": [*IO, point("D", 5, **{"class": "actuator"})]},
            [("bad_class", "io[8].class", None)],
        ),
        (
            {"variables": [{"name": "A", "type": "BOOL"}]},
            [("duplicate_name", "variables[0].name", None)],
        ),
        (
            {"variables": [{"name": "TON", "type": "BOOL"}]},
            [("reserved_name", "variables[0].name", None)],
        ),
        (
            {"variables": [{"name": "V", "type": "BOOL", "initial": 1}]},
            [("bad_initial", "variables[0].initial", None)],
        ),
        (
            {"variables": [{"name": "V", "type": "INT", "initial": True}]},
            [("bad_initial", "variables[0].initial", None)],
        ),
        ({"name": "level"}, [("duplicate_name", "name", None)]),
        ({"name": "program"}, [("reserved_name", "name", None)]),
    ],
)
def test_declaration_problems(changes: Doc, expected: list[tuple[str, str, str | None]]) -> None:
    assert found(OK, **changes) == expected


def test_a_block_name_is_used_once() -> None:
    again = rung(no("B"), block=T1, id="r2")
    assert found(rung(no("A"), block=T1), again) == [
        ("duplicate_name", "rungs[1].block.name", "r2")
    ]
    assert found(rung(no("A"), block=timer("ton", "S1", 5))) == [
        ("duplicate_name", "rungs[0].block.name", "r1")
    ]


# --- ST blocks -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "code"),
    [
        # Sequences and decisions
        ("IF A THEN HMI := 1; END_IF;", "st_not_allowed"),
        ("CASE N OF 1: K := 2; END_CASE;", "st_not_allowed"),
        ("FOR N := 1 TO 5 DO K := N; END_FOR;", "st_not_allowed"),
        ("WHILE TRUE DO N := 1; END_WHILE;", "st_not_allowed"),
        ("RETURN;", "st_not_allowed"),
        ("HMI := N AND 1;", "st_syntax"),
        ("HMI := NOT N;", "st_not_allowed"),
        ("HMI := SEL(N, 1, 2);", "st_not_allowed"),
        ("T1(IN := 1);", "st_not_allowed"),
        ("N := LIMIT(0, N + 1, 5);", "st_feedback"),
        ("N := K; K := N;", "st_feedback"),
        # Actuators and BOOLs
        ("VALVE := LEVEL / 2;", "st_actuator"),
        ("Y := 1;", "st_not_int"),
        ("HMI := A;", "st_not_int"),
        ("HMI := UNKNOWN;", "unknown_name"),
        ("UNKNOWN := 1;", "unknown_name"),
        # Break-outs
        ("HMI := 1; (* *) Y := TRUE;", "st_not_allowed"),
        ("HMI := 1; // hidden", "st_not_allowed"),
        ("{external Y = 1; }", "st_not_allowed"),
        ("HMI := 1; END_PROGRAM PROGRAM x", "st_syntax"),
        ("HMI := %IW5;", "st_syntax"),
        ("HMI := INT#5;", "st_syntax"),
        ("HMI := 16#FF;", "st_syntax"),
        ("HMI := 1.5;", "st_syntax"),
        ("HMI := N[1];", "st_syntax"),
        ("HMI := 'x';", "st_syntax"),
        ("HMI := LÉVEL;", "st_syntax"),
        # Unfinished text
        ("HMI := 1", "st_syntax"),
        ("HMI := ;", "st_syntax"),
        ("HMI := (1;", "st_syntax"),
        ("HMI := MIN(1);", "st_syntax"),
        ("HMI = 1;", "st_syntax"),
        ("5 := 1;", "st_syntax"),
        ("C1.CV := 1;", "st_syntax"),
        ("   ", "st_syntax"),
        ("HMI := MOD;", "st_syntax"),
        ("HMI := LIMIT(5, N, 1);", "st_syntax"),
        ("HMI := LIMIT(N, 1, 5);", "st_syntax"),
        # Arithmetic that could fail or wrap
        ("HMI := LEVEL / 0;", "st_divisor"),
        ("HMI := LEVEL / N;", "st_divisor"),
        ("HMI := LEVEL MOD (5 - 5);", "st_divisor"),
        ("HMI := LEVEL + N;", "st_overflow"),
        ("HMI := -LEVEL;", "st_overflow"),
        ("HMI := ABS(LEVEL);", "st_overflow"),
        ("HMI := LEVEL * N * K / 1000000;", "st_overflow"),
        ("HMI := 40000;", "st_overflow"),
        ("HMI := 9999999999 / 9999999999;", "st_overflow"),
        # Limits
        ("HMI := " + "(" * 20 + "1" + ")" * 20 + ";", "st_syntax"),
        ("HMI := 0" + " + 1" * 65 + ";", "st_syntax"),
        ("HMI := 1; " * 17, "st_syntax"),
    ],
)
def test_st_block_rules(text: str, code: str) -> None:
    problems = validate(sample(st(text)))
    assert problems
    assert problems[0].code == code, problems
    assert (problems[0].path, problems[0].rung) == ("rungs[0].st", "maths")


@pytest.mark.parametrize(
    "text",
    [
        "HMI := LEVEL * 100 / 27648;",
        "HMI := LIMIT(-32768, LEVEL + N, 32767);",
        "HMI := MIN(LEVEL, N) / 2 + MAX(K, 5) / 2;",
        "HMI := ABS(LEVEL / 2);",
        "HMI := LEVEL MOD 100;",
        "N := LEVEL / 2; K := N / 2; HMI := K;",
    ],
)
def test_scaling_is_allowed(text: str) -> None:
    assert found(st(text)) == []


def test_an_st_value_has_one_writer() -> None:
    expected = [("st_two_writers", "rungs[1].outputs[0].tag", "r1")]
    assert found(st("N := 1;"), rung(no("A"), move(2, "N"))) == expected
    assert found(st("N := 1; N := 2;")) == [("st_two_writers", "rungs[0].st", "maths")]


def test_feedback_across_blocks_is_found() -> None:
    assert found(st("N := K / 2;"), st("K := N / 2;", id="more")) == [
        ("st_feedback", "rungs[0].st", "maths"),
        ("st_feedback", "rungs[1].st", "more"),
    ]


# --- I/O map and documents ---------------------------------------------------------------------


def test_the_io_map_is_checked_against_the_specification() -> None:
    ladder = sample(OK)
    assert validate(ladder, ladder.io) == []
    moved = [LadderIoPoint.model_validate(p) for p in [*IO[1:], point("EXTRA", 9)]]
    moved[0] = moved[0].model_copy(update={"address": 7})
    assert [(p.code, p.path) for p in validate(ladder, moved)] == [
        ("io_mismatch", "io[0]"),
        ("io_mismatch", "io[1]"),
        ("io_mismatch", "io"),
    ]
    indicator = [p.model_copy(update={"output_class": "indicator"}) for p in ladder.io]
    assert {p.path for p in validate(ladder, indicator)} == {"io[4]", "io[5]", "io[6]"}


def test_shape_problems_name_the_place() -> None:
    broken = sample_document(rung(series(no("A"), {"type": "no", "tag": "a"}), coil("Y")))
    broken["rungs"][0]["block"] = {**C1, "reset": {"type": "no"}}
    broken["variables"] = [{"name": "V", "type": "INT", "initial": 99999}]
    with pytest.raises(LadderInvalidError) as caught:
        parse_ladder(broken)
    assert {p.path for p in caught.value.problems} == {
        "variables[0].initial",
        "rungs[0].logic.items[1].tag",
        "rungs[0].block.reset.tag",
    }
    assert {p.code for p in caught.value.problems} == {"shape"}


def test_large_and_deep_documents_are_refused_before_parsing() -> None:
    deep: Any = no("A")
    for _ in range(50_000):
        deep = {"type": "series", "items": [deep]}
    with pytest.raises(LadderTooLargeError):
        parse_ladder(sample_document(rung(deep, coil("Y"))))
    with pytest.raises(LadderTooLargeError):
        parse_ladder({**sample_document(OK), "padding": "x" * 300_000})


def test_the_problem_list_is_capped() -> None:
    rungs = [rung(no("X"), coil("S1", "set"), id=f"r{i}") for i in range(80)]
    assert len(validate(sample(*rungs))) == 50


@pytest.mark.parametrize(
    "path",
    [
        *(ROOT / "plants").rglob("*.ladder.json"),
        *(ROOT / "schemas/examples/ladder").glob("valid-*"),
    ],
    ids=lambda p: p.name,
)
def test_reference_ladders_are_valid(path: Path) -> None:
    assert validate(parse_ladder(json.loads(path.read_text()))) == []


@pytest.mark.parametrize(
    "path", sorted((ROOT / "schemas/examples/ladder").glob("invalid-*")), ids=lambda p: p.name
)
def test_invalid_examples_are_refused(path: Path) -> None:
    with pytest.raises(LadderInvalidError):
        parse_ladder(json.loads(path.read_text()))
