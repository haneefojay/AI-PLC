"""The exact ST of every ladder element and nesting case (B6 Definition of Done 3)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from aiplc_ladder import LadderInvalidError, RungLines, compile_ladder, parse_ladder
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
from aiplc_ladder.compiler import comment
from aiplc_ladder.testing import sample, sample_document

ROOT = Path(__file__).parents[3]
AB = series(no("A"), no("B"))
A_OR_B = parallel(no("A"), no("B"))


def body(*rungs: Doc) -> list[str]:
    """The ST between ``END_VAR`` and ``END_PROGRAM`` without indentation or comments."""
    lines = compile_ladder(sample(*rungs)).source.splitlines()
    found = lines[lines.index("  END_VAR") + 1 : lines.index("END_PROGRAM")]
    return [line[2:] for line in found if line and not line.startswith("  (*")]


@pytest.mark.parametrize(
    ("logic", "expected"),
    [
        (no("A"), "A"),
        (nc("A"), "NOT A"),
        (compare("LEVEL", "=", 5), "LEVEL = 5"),
        (compare("LEVEL", "<>", -5), "LEVEL <> -5"),
        (compare("LEVEL", "<", "N"), "LEVEL < N"),
        (compare("LEVEL", "<=", 0), "LEVEL <= 0"),
        (compare("LEVEL", ">", 32767), "LEVEL > 32767"),
        (compare("LEVEL", ">=", -32768), "LEVEL >= -32768"),
        (AB, "A AND B"),
        (A_OR_B, "A OR B"),
        (series(A_OR_B, nc("C")), "(A OR B) AND NOT C"),
        (parallel(AB, nc("C")), "(A AND B) OR NOT C"),
        (series(compare("LEVEL", "<", 5), no("A")), "LEVEL < 5 AND A"),
        # Nesting that means nothing is not shown; nesting that means something keeps parentheses.
        (series(no("A")), "A"),
        (parallel(series(parallel(nc("A")))), "NOT A"),
        (series(AB, no("C")), "A AND B AND C"),
        (parallel(A_OR_B, no("C")), "A OR B OR C"),
        (series(parallel(AB, no("C")), A_OR_B), "((A AND B) OR C) AND (A OR B)"),
        (series(parallel(AB), no("C")), "A AND B AND C"),
    ],
)
def test_conditions(logic: Doc, expected: str) -> None:
    assert body(rung(logic, coil("Y"))) == [f"Y := {expected};"]


def test_set_reset_and_move() -> None:
    assert body(rung(no("A"), coil("S1", "set"))) == ["IF A THEN", "  S1 := TRUE;", "END_IF;"]
    assert body(rung(no("A"), coil("S1", "reset"))) == ["IF A THEN", "  S1 := FALSE;", "END_IF;"]
    assert body(rung(no("A"), move(-7, "VALVE"))) == ["IF A THEN", "  VALVE := -7;", "END_IF;"]
    assert body(rung(None, move("N", "VALVE"), move(3, "HMI"))) == ["VALVE := N;", "HMI := 3;"]


def test_a_step_transition_is_one_statement() -> None:
    assert body(rung(AB, coil("S1", "reset"), coil("S2", "set"), move(1, "N"))) == [
        "IF A AND B THEN",
        "  S1 := FALSE;",
        "  S2 := TRUE;",
        "  N := 1;",
        "END_IF;",
    ]


def test_outputs_that_could_change_the_conditions_use_the_stored_power() -> None:
    logic = parallel(no("A"), no("Y"))
    result = compile_ladder(sample(rung(logic, coil("Y"), coil("S1", "set"), coil("Z"))))
    assert "    _POWER : BOOL;" in result.source.splitlines()
    assert body(rung(logic, coil("Y"), coil("S1", "set"), coil("Z"))) == [
        "_POWER := A OR Y;",
        "Y := _POWER;",
        "IF _POWER THEN",
        "  S1 := TRUE;",
        "END_IF;",
        "Z := _POWER;",
    ]
    assert "_POWER" not in compile_ladder(sample(rung(logic, coil("Y")))).source


@pytest.mark.parametrize("kind", ["ton", "tof", "tp"])
def test_timers(kind: str) -> None:
    timed = rung(AB, coil("Y"), coil("Z"), block=timer(kind, "T1", 1500))
    assert body(timed) == ["T1(IN := A AND B, PT := T#1500ms);", "Y := T1.Q;", "Z := T1.Q;"]
    source = compile_ladder(sample(timed)).source.splitlines()
    assert f"    T1 : {kind.upper()};" in source
    assert "    _POWER : BOOL;" not in source


def test_named_times_become_constants() -> None:
    times = [
        {"name": "RUN_TIME", "value_ms": 1500, "description": "How long it runs"},
        {"name": "HALF_WAY", "value_ms": 750},
    ]
    rungs = [
        rung(no("A"), coil("Y"), block=timer("ton", "T1", "RUN_TIME")),
        rung(compare("T1.ET", ">=", "HALF_WAY"), coil("Z"), id="r2"),
    ]
    lines = compile_ladder(sample(*rungs, times=times)).source.splitlines()
    assert lines[1:7] == [
        "PROGRAM test_program",
        "  VAR CONSTANT",
        "    RUN_TIME : TIME := T#1500ms;  (* How long it runs *)",
        "    HALF_WAY : TIME := T#750ms;",
        "  END_VAR",
        "  VAR",
    ]
    assert "  T1(IN := A, PT := RUN_TIME);" in lines
    assert "  Z := T1.ET >= HALF_WAY;" in lines
    # An empty list is the same as no list.
    plain = rung(no("A"), coil("Y"))
    assert compile_ladder(sample(plain, times=[])) == compile_ladder(sample(plain))


def test_counters() -> None:
    up = {"type": "ctu", "name": "C1", "preset": 5, "reset": A_OR_B}
    down = {"type": "ctd", "name": "C2", "preset": 3, "load": nc("B")}
    assert body(rung(no("C"), block=up), rung(no("C"), coil("Y"), block=down, id="r2")) == [
        "C1(CU := C, R := A OR B, PV := 5);",
        "C2(CD := C, LD := NOT B, PV := 3);",
        "Y := C2.Q;",
    ]


def test_block_values_in_other_rungs() -> None:
    up = {"type": "ctu", "name": "C1", "preset": 5, "reset": no("C1.Q")}
    assert body(
        rung(no("A"), block=timer("ton", "T1", 2000)),
        rung(no("T1.Q"), block=up, id="r2"),
        rung(
            series(compare("T1.ET", ">=", 500), compare("C1.CV", "<", 3), nc("C1.Q")),
            coil("Y"),
            id="r3",
        ),
        rung(None, move("C1.CV", "HMI"), id="r4"),
    )[2:] == ["Y := T1.ET >= T#500ms AND C1.CV < 3 AND NOT C1.Q;", "HMI := C1.CV;"]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("HMI:=LEVEL/100;", "HMI := LEVEL / 100;"),
        ("HMI := (LEVEL * 100) / 27648;", "HMI := LEVEL * 100 / 27648;"),
        ("HMI := LEVEL / (100 * 2) ;", None),
        ("HMI := limit(0, LEVEL - (N - K), 100);", "HMI := LIMIT(0, LEVEL - (N - K), 100);"),
        ("HMI := MIN(LEVEL, 5) - -3;", "HMI := MIN(LEVEL, 5) - (-3);"),
        ("HMI := -LEVEL / 2;", "HMI := (-LEVEL) / 2;"),
        (
            "HMI := MAX(-(LEVEL + 1) / 4, ABS(N) mod 7);",
            "HMI := MAX((-(LEVEL + 1)) / 4, ABS(N) MOD 7);",
        ),
        ("HMI := 5 * (LEVEL / 10);", "HMI := 5 * (LEVEL / 10);"),
        ("HMI := -4;", "HMI := -4;"),
    ],
)
def test_st_blocks_are_written_from_the_parsed_form(text: str, expected: str | None) -> None:
    if expected is None:
        with pytest.raises(LadderInvalidError):
            body(st(text))
    else:
        assert body(st(text)) == [expected]


def test_long_conditions_use_one_line_per_operand() -> None:
    names = [f"INTERLOCK_NUMBER_{i}" for i in range(6)]
    variables = [{"name": name, "type": "BOOL"} for name in names]
    variables += [{"name": "C9", "type": "BOOL"}]
    up = {"type": "ctu", "name": "C1", "preset": 5, "reset": parallel(*map(no, names))}
    result = compile_ladder(
        sample(
            rung(series(*map(no, names)), coil("Y")),
            rung(series(*map(no, names)), block=up, id="r2"),
            variables=variables,
        )
    )
    lines = result.source.splitlines()
    start = lines.index("  Y := INTERLOCK_NUMBER_0")
    assert lines[start + 1] == "    AND INTERLOCK_NUMBER_1"
    assert lines[start + 5] == "    AND INTERLOCK_NUMBER_5;"
    assert "    PV := 5);" in lines
    assert max(map(len, lines)) <= 100
    assert result.source_map[0] == RungLines("r1", start, start + 6)


def test_the_whole_program() -> None:
    text = compile_ladder(
        sample(
            rung(no("A"), coil("Y"), id="run", comment="Run while A is on."),
            st("HMI := LEVEL / 100;"),
            io=[
                point("A", 10, description="Start *) button"),
                point("LEVEL", 3, type="INT"),
                point("Y", 9, "output"),
                point("HMI", 2, "output", "INT", **{"class": "indicator"}),
            ],
            variables=[
                {"name": "S1", "type": "BOOL", "initial": True, "description": "First step"},
                {"name": "S2", "type": "BOOL", "initial": False},
                {"name": "N", "type": "INT", "initial": -4},
            ],
        )
    )
    assert text.source == (
        """(* Compiled from the ladder model test_program (ladder.v1). *)
PROGRAM test_program
  VAR
    A AT %IX1.2 : BOOL;  (* Start * ) button *)
    LEVEL AT %IW3 : INT;
    Y AT %QX1.1 : BOOL;
    HMI AT %QW2 : INT;
    S1 : BOOL := TRUE;  (* First step *)
    S2 : BOOL := FALSE;
    N : INT := -4;
  END_VAR

  (* run: Run while A is on. *)
  Y := A;

  (* maths: Maths. *)
  HMI := LEVEL / 100;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : test_program;
  END_RESOURCE
END_CONFIGURATION
"""
    )
    assert text.source_map == (RungLines("run", 13, 14), RungLines("maths", 16, 17))


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("plain", "(* plain *)"),
        ("a *) PUMP := TRUE; (* b", "(* a * ) PUMP := TRUE; ( * b *)"),
        ("(*)", "(* ( * ) *)"),
        ("**))((**", "(* ** ))(( ** *)"),
        ("two\nlines\tand\x00control\u2028x", "(* two lines and control x *)"),
    ],
)
def test_comments_cannot_be_ended_by_their_text(text: str, expected: str) -> None:
    assert comment(text) == expected
    assert comment(text)[2:-2].count("*)") == 0


def test_a_model_with_problems_is_not_compiled() -> None:
    with pytest.raises(LadderInvalidError) as caught:
        compile_ladder(sample(rung(no("MISSING"), coil("Y"))))
    assert [p.code for p in caught.value.problems] == ["unknown_name"]


def test_a_program_over_the_source_limit_is_refused() -> None:
    long = "x" * 200
    names = [f"V{i:03}{'_' * 26}" for i in range(100)]
    variables = [{"name": name, "type": "BOOL"} for name in names]
    logic = series(*map(no, names[:30]))
    rungs = [rung(logic, coil(names[i], "set"), id=f"r{i}", comment=long) for i in range(66)]
    with pytest.raises(LadderInvalidError) as caught:
        compile_ladder(parse_ladder(sample_document(*rungs, variables=variables)))
    assert caught.value.problems[0].code == "too_large"


def test_reference_ladders_compile_the_same_every_time() -> None:
    paths = [
        *(ROOT / "plants").rglob("*.ladder.json"),
        *(ROOT / "schemas/examples/ladder").glob("valid-*.json"),
    ]
    assert len(paths) >= 6
    for path in paths:
        ladder = parse_ladder(json.loads(path.read_text()))
        first = compile_ladder(ladder)
        again = compile_ladder(parse_ladder(ladder.model_dump(mode="json")))
        assert first == again
        assert [lines.rung for lines in first.source_map] == [r.id for r in ladder.rungs]
