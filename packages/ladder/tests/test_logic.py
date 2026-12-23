"""Which programs have the same logic: only the values of named times may differ (ADR-0020)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from aiplc_ladder import compile_ladder, parse_ladder, same_logic

ROOT = Path(__file__).parents[3]
GOLDEN = (ROOT / "plants/wastewater-sbr/golden.st").read_text()


def test_only_named_times_differ() -> None:
    slower = GOLDEN.replace("T#9s", "T#180s").replace("T#1500ms", "TIME#1m30s")
    assert slower != GOLDEN
    assert same_logic(GOLDEN, slower)
    assert same_logic(slower, GOLDEN)


def test_comments_white_space_and_case_do_not_count() -> None:
    other = GOLDEN.replace("(* NTU *)", "// turbidity").replace("  step := 2;", "\n STEP:=2 ;")
    assert other != GOLDEN
    assert same_logic(GOLDEN, other)


@pytest.mark.parametrize(
    ("old", "new"),
    [
        ("CLEAR_NTU : INT := 50", "CLEAR_NTU : INT := 60"),
        ("INTERVAL := T#20ms", "INTERVAL := T#40ms"),
        ("PT := FEED_LIMIT", "PT := DECANT_LIMIT"),
        ("PT := AERATE_TIME", "PT := T#3s"),
        ("AERATE_TIME : TIME := T#3s", "AERATE_TIME : TIME := T#3s + T#1s"),
        ("AERATE_TIME : TIME := T#3s", "AERATE_TIME : LTIME := LTIME#3s"),
        ("NOT T2_HIGH AND ", ""),
        ("T2_HIGH AT %IX0.6", "T2_HIGH AT %IX0.7"),
        ("VAR CONSTANT", "VAR"),
        ("wastewater_control", "other_name"),
        ("  BUZZER := alarm;", "  BUZZER := alarm; {pragma}"),
    ],
)
def test_every_other_difference_counts(old: str, new: str) -> None:
    changed = GOLDEN.replace(old, new)
    assert changed != GOLDEN
    assert not same_logic(GOLDEN, changed)


def test_a_time_outside_the_constants_counts() -> None:
    """A time in the logic, or the start value of a variable, is not a named process time."""
    inline = GOLDEN.replace("PT := FEED_LIMIT", "PT := T#9s")
    assert not same_logic(inline, inline.replace("PT := T#9s", "PT := T#10s"))
    variable = GOLDEN.replace("    alarm : BOOL;", "    alarm : BOOL;\n    pause : TIME := T#1s;")
    longer = variable.replace("pause : TIME := T#1s", "pause : TIME := T#2s")
    assert not same_logic(variable, longer)


def test_a_text_with_parts_that_are_not_tokens_is_equal_only_to_itself() -> None:
    odd = GOLDEN + "{pragma}"
    assert same_logic(odd, odd)
    assert not same_logic(odd, odd.replace("T#9s", "T#10s"))


def _ladder(**changes: Any) -> str:
    document = json.loads((ROOT / "plants/wastewater-sbr/golden.ladder.json").read_text())
    return compile_ladder(parse_ladder({**document, **changes})).source


def test_ladders_are_compared_by_their_st() -> None:
    times = json.loads((ROOT / "plants/wastewater-sbr/golden.ladder.json").read_text())["times"]
    longer = [{**time, "value_ms": time["value_ms"] * 20, "description": "x"} for time in times]
    assert same_logic(_ladder(), _ladder(times=longer))
    assert not same_logic(_ladder(), _ladder(name="other"))
