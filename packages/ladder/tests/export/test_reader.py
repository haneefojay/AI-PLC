"""Reading Structured Text for the exports, and every reason for having no XML (export.md §5)."""

from __future__ import annotations

import time

import pytest

from aiplc_ladder.export import ExportRefusedError, RefusalCode, read_program
from aiplc_ladder.export.reader import ArrayType, DerivedType, ElementaryType, normal_address

CONFIGURATION = """
CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK fast(INTERVAL := T#10ms, PRIORITY := 0);
    TASK event_task(SINGLE := TRUE, PRIORITY := 1);
    PROGRAM main_inst WITH fast : demo;
  END_RESOURCE
END_CONFIGURATION
"""


def program(declarations: str = "a : BOOL;", body: str = "a := TRUE;", before: str = "") -> str:
    return (
        f"{before}PROGRAM demo\nVAR\n{declarations}\nEND_VAR\n{body}\nEND_PROGRAM\n{CONFIGURATION}"
    )


def refused(source: str) -> list[tuple[str, int | None]]:
    with pytest.raises(ExportRefusedError) as caught:
        read_program(source)
    assert all(refusal.message.endswith((".", ").")) for refusal in caught.value.refusals)
    return [(refusal.code.value, refusal.line) for refusal in caught.value.refusals]


def test_declarations_keep_their_type_value_address_and_comments() -> None:
    [pou] = read_program(
        program(
            "(* About a. *)\n"
            "a AT %ix0.1 : bool; (* First *) // second\n"
            "b, c : INT := -5; (* pair *)\n"
            "d : ARRAY[0..3, -1..N] OF ARRAY[1..2] OF REAL;\n"
            "e : STRING[8] := 'it$'s; (* no *)';\n"
            "f : WSTRING(9);\n"
            "t : TON;\n"
            "g (* inside *) : TIME := T#1h2m;\n"
            "when : DATE_AND_TIME;\n"
            "(* The end. *)"
        )
    ).pous
    found = {v.name: v for v in pou.variables()}
    assert (found["a"].address, found["a"].type) == ("%IX0.1", ElementaryType("BOOL"))
    assert found["a"].comments == ("About a.", "First", "second")
    assert [found[n].initial for n in "bc"] == ["-5", "-5"]
    assert found["c"].comments == ("pair",)
    inner = ArrayType((("1", "2"),), ElementaryType("REAL"))
    assert found["d"].type == ArrayType((("0", "3"), ("-1", "N")), inner)
    assert found["e"].initial == "'it$'s; (* no *)'"
    assert [found[n].type for n in "ef"] == [
        ElementaryType("STRING", "8"),
        ElementaryType("WSTRING", "9"),
    ]
    assert found["t"].type == DerivedType("TON")
    assert (found["g"].comments, found["g"].initial) == (("inside",), "T#1h2m")
    assert found["when"].type == ElementaryType("DT")
    assert found["when"].comments == ("The end.",)


def test_every_pou_and_section_is_read_in_order() -> None:
    source = program(
        "END_VAR\n(* between *)\nVAR CONSTANT\nn : INT := 3;\nEND_VAR\nVAR RETAIN\nr : latch;",
        before=(
            "(* A block. *)\nFUNCTION_BLOCK latch\nVAR_INPUT s : BOOL; END_VAR\n"
            "VAR_OUTPUT q : BOOL; END_VAR\nVAR_TEMP x : BOOL; END_VAR\nq := s OR q;\n"
            "END_FUNCTION_BLOCK\n"
            "FUNCTION twice : INT\nVAR_INPUT v : INT; END_VAR\ntwice := v * 2;\nEND_FUNCTION\n"
        ),
    )
    read = read_program(source)
    assert [(p.type, p.name) for p in read.pous] == [
        ("functionBlock", "latch"),
        ("function", "twice"),
        ("program", "demo"),
    ]
    latch, twice, demo = read.pous
    assert [s.kind for s in latch.sections] == ["input", "output", "temp"]
    assert (latch.preamble, latch.body) == (("(* A block. *)",), "q := s OR q;")
    assert twice.return_type == ElementaryType("INT")
    assert [s.qualifiers for s in demo.sections] == [(), ("CONSTANT",), ("RETAIN",)]
    assert demo.preamble == ("(* between *)",)
    assert read.tasks == (("fast", "T#10ms"), ("event_task", None))
    assert read.configuration == CONFIGURATION.strip()


def test_the_body_is_the_text_as_written() -> None:
    body = "\n  (* one *)\n\n  a := TRUE; // two\n    a := FALSE;   "
    [pou] = read_program(program(body=body)).pous
    assert pou.body == "  (* one *)\n\n  a := TRUE; // two\n    a := FALSE;"
    windows = read_program(program(body=body).replace("\n", "\r\n"))
    assert windows.pous[0].body == pou.body


@pytest.mark.parametrize(
    ("declarations", "body", "code", "line"),
    [
        ("a : BOOL;", "a := %IX0.0;", "direct_address", 5),
        ("a AT %QX0.0 : BOOL; b AT %Q0.0 : BOOL;", "a := b;", "shared_address", 3),
        ("a, b AT %QX0.0 : BOOL;", "a := b;", "shared_address", 3),
        ("a AT %MW0 : INT;", "a := 1;", "memory_address", 3),
        ("a AT %I* : BOOL;", ";", "memory_address", 3),
        ("END_VAR VAR_EXTERNAL a : BOOL;", ";", "global_variables", 3),
        ("a : colour;", ";", "unsupported_declaration", 3),
        ("a : LTIME;", ";", "unsupported_declaration", 3),
        ("a : INT(0..10);", ";", "unsupported_declaration", 3),
        ("a AT %IW0 : ARRAY[0..1] OF INT;", ";", "unsupported_declaration", 3),
        ("a : ARRAY[0..1] OF INT := [1, 2];", ";", "unsupported_initial_value", 3),
        ("t : TON := (PT := T#1s);", ";", "unsupported_initial_value", 3),
        ("a : BOOL;", "(* x (* y *) a := TRUE; *)", "nested_comment", 5),
        ("a : BOOL;", "/* x */ a := TRUE;", "unsupported_comment", 5),
        ("{attribute 'x'} a : BOOL;", ";", "pragma", 3),
        ("a : BOOL;", "(* \x07 *)", "characters", 5),
        ("a : BOOL;", "// x\ra := TRUE;", "characters", 5),
        ("a : BOOL;", "// x\u2028a := TRUE;", "characters", 5),
        ("a : BOOL;", "é := TRUE;", "unreadable", 5),
        ("a : BOOL;", "(* no end", "unreadable", 5),
        ("a : BOOL;", "s := 'no end;", "unreadable", 5),
        ("a : BOOL;", "a := b; VAR b : BOOL; END_VAR", "unreadable", 5),
        ("a BOOL;", ";", "unreadable", 3),
        ("a : BOOL := ;", ";", "unreadable", 3),
        ("a : ARRAY[0..1 OF INT;", ";", "unreadable", 3),
        ("a : ARRAY[1] OF INT;", ";", "unreadable", 3),
        ("a : STRING[1;", ";", "unreadable", 3),
    ],
)
def test_programs_without_an_xml_export(declarations: str, body: str, code: str, line: int) -> None:
    assert (code, line) in refused(program(declarations, body))


def test_whole_program_reasons() -> None:
    assert refused("") == [("unreadable", None)]
    assert refused("a := 1;") == [("unreadable", 1)]
    assert refused("PROGRAM p\nVAR a : BOOL; END_VAR\na := TRUE;") == [("unreadable", 3)]
    assert refused("FUNCTION f : INT\nf := 1;\nEND_FUNCTION") == [("unreadable", None)]
    types = "TYPE c : (r, g); END_TYPE\n"
    assert refused(program(before=types)) == [("unsupported_declaration", 1)]
    # A variable list of the configuration, and an address in an instance's parameters.
    globals_ = program().replace("RESOURCE Res0", "VAR_GLOBAL g : INT; END_VAR RESOURCE Res0")
    assert [code for code, _ in refused(globals_)] == ["global_variables"]
    wired = program().replace(": demo;", ": demo(a := %IX0.0);")
    assert [code for code, _ in refused(wired)] == ["direct_address"]


def test_one_address_for_several_instances_is_shared() -> None:
    twice = program("a AT %QX0.0 : BOOL;").replace(
        "PROGRAM main_inst WITH fast : demo;",
        "PROGRAM one WITH fast : demo; PROGRAM two WITH fast : DEMO;",
    )
    assert refused(twice) == [("shared_address", 3)]
    block = "FUNCTION_BLOCK fb\nVAR a AT %QX0.0 : BOOL; END_VAR\na := TRUE;\nEND_FUNCTION_BLOCK\n"
    assert refused(program("x : fb;", "x();", block)) == [("shared_address", 2)]


def test_every_reason_is_reported_once() -> None:
    source = program("a AT %MX0.0 : BOOL; b : colour;", "a := %IX0.0; {x}")
    assert [code for code, _ in refused(source)] == [
        "pragma",
        "memory_address",
        "unsupported_declaration",
        "direct_address",
    ]


@pytest.mark.parametrize(
    ("given", "expected"),
    [
        ("%IX0.0", "%IX0.0"),
        ("%i0.0", "%IX0.0"),
        ("%qx00.07", "%QX0.7"),
        ("%QX3", "%QX3.0"),
        ("%qw12", "%QW12"),
        ("%MW1", None),
        ("%I*", None),
        ("%", None),
    ],
)
def test_addresses_have_one_spelling(given: str, expected: str | None) -> None:
    assert normal_address(given) == expected


@pytest.mark.parametrize(
    "text",
    [
        *("(*" * 32_000, "{" * 64_000, "{}" * 32_000, "'" * 64_000, "%" * 64_000, "x:" * 32_000),
        "PROGRAM p VAR a : " + "ARRAY[0..1] OF " * 4_000 + "INT; END_VAR END_PROGRAM",
        "PROGRAM p VAR a : BOOL;" + "(**)" * 15_000 + "END_VAR END_PROGRAM",
    ],
)
def test_hostile_text_ends_quickly(text: str) -> None:
    started = time.perf_counter()
    try:
        read_program(text)
    except ExportRefusedError as refusal:
        assert {r.code for r in refusal.refusals} <= set(RefusalCode)
    assert time.perf_counter() - started < 5
