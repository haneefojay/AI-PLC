"""The name and addresses of a program (docs/specs/deploy-protocol.md section 2)."""

from __future__ import annotations

from pathlib import Path

from aiplc_ladder import outline

ROOT = Path(__file__).parents[3]


def test_the_golden_program_of_the_rig() -> None:
    source = (ROOT / "plants/wastewater-rig/golden.st").read_text(encoding="utf-8")
    found = outline(source)
    assert found is not None
    assert found.name == "wastewater_control"
    assert found.located["ESTOP"] == "%IX0.2"
    assert found.addresses == set(found.located.values())
    assert len(found.addresses) == 17


def test_an_address_without_a_variable_counts_and_a_comment_does_not() -> None:
    found = outline(
        "(* PROGRAM not_me %QX9.0 *)\nPROGRAM Pump_Control\n  VAR a AT %ix0.1 : BOOL; m AT %MX0.0 :"
        " BOOL; END_VAR\n  // %QX7.0\n  %qx0.3 := a;\nEND_PROGRAM\n"
    )
    assert found is not None
    assert found.name == "Pump_Control"
    assert found.addresses == {"%IX0.1", "%QX0.3"}
    assert found.located == {"A": "%IX0.1"}


def test_what_cannot_be_read_is_not_guessed() -> None:
    assert outline("PROGRAM p\n  {external code}\nEND_PROGRAM") is None
    assert outline("PROGRAM p\n  VAR a AT %I* : BOOL; END_VAR\nEND_PROGRAM") is None
    assert outline("PROGRAM p\n  \N{SNOWMAN} ;\nEND_PROGRAM") is None
    assert outline("FUNCTION f : BOOL\nEND_FUNCTION") is None
