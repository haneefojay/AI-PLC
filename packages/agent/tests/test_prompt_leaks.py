"""The prompts teach a format. They must hold nothing of a program they are measured with.

Every statement and rung of every program in ``plants/`` and ``benchmark/`` is compared with the
prompts after the names of tags are replaced, so a renamed copy is found too. Task descriptions and
names must not appear either (docs/specs/agent-tools.md, docs/specs/benchmark.md).
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any, cast

import pytest

from aiplc_agent import engine
from aiplc_agent.engine import PROMPTS, ROOT, st_prompt, system_prompt

ST_PROMPTS = [st_prompt(engine.ST_PROMPT_VERSION)]
CURRENT = {"agent": system_prompt(engine.PROMPT_VERSION), "st": ST_PROMPTS[0]}
SOURCES = sorted([*ROOT.glob("plants/**/*.st"), *ROOT.glob("benchmark/**/*.st")])
LADDERS = sorted([*ROOT.glob("plants/**/*.ladder.json"), *ROOT.glob("benchmark/**/*.ladder.json")])
WORDS = frozenset(
    re.findall(
        r"\w+",
        "IF THEN ELSIF ELSE END_IF CASE OF END_CASE AND OR NOT XOR MOD TRUE FALSE PROGRAM"
        " END_PROGRAM VAR END_VAR CONSTANT AT BOOL INT DINT TIME TON TOF TP CTU CTD R_TRIG F_TRIG"
        " IN PT Q ET CONFIGURATION END_CONFIGURATION RESOURCE END_RESOURCE ON PLC TASK INTERVAL"
        " PRIORITY WITH LIMIT MIN MAX ABS",
    )
)
#: What every program holds.
BOILERPLATE = {
    "a := 0",
    "a : INT := 0",
    "END_PROGRAM CONFIGURATION a RESOURCE b ON PLC TASK c ( INTERVAL := T#20ms , PRIORITY := 0 )",
}
#: What the format and the prompt's own advice make: a step that ends on one condition, a sequence
#: of three steps that starts when it is ready and no step is active, and an output that follows
#: three contacts. They hold no time, no number and no polarity of any plant.
COMMON_RUNGS = {
    '{"kind": "logic", "logic": {"items": [{"tag": "n0", "type": "no"},'
    ' {"tag": "n1", "type": "no"}, {"tag": "n2", "type": "nc"}, {"tag": "n3", "type": "nc"},'
    ' {"tag": "n4", "type": "nc"}], "type": "series"}, "outputs": [{"tag": "n2", "type": "set"}]}',
    '{"kind": "logic", "logic": {"items": [{"tag": "n0", "type": "no"},'
    ' {"tag": "n1", "type": "no"}], "type": "series"},'
    ' "outputs": [{"tag": "n0", "type": "reset"}, {"tag": "n2", "type": "set"}]}',
    '{"kind": "logic", "logic": {"items": [{"tag": "n0", "type": "no"},'
    ' {"tag": "n1", "type": "no"}, {"tag": "n2", "type": "no"}], "type": "series"},'
    ' "outputs": [{"tag": "n3", "type": "coil"}]}',
}


def _statements(source: str) -> Iterator[str]:
    """Each statement with its names replaced in order of appearance, comments dropped."""
    source = re.sub(r"\(\*.*?\*\)", " ", source, flags=re.DOTALL)
    source = re.sub(r"\b(END_IF|END_CASE|END_VAR|VAR|CONSTANT)\b;?", r"\1;", source)
    source = re.sub(r"\b(THEN|ELSE)\b", r"\1;", source)
    for raw in source.split(";"):
        tokens = re.findall(r"T#\w+|%\w+(?:\.\d+)?|\w+|:=|<=|>=|<>|[^\s\w]", raw)
        names: dict[str, str] = {}
        found: list[str] = []
        for token in tokens:
            if token.upper() in WORDS or not re.match(r"[A-Za-z_]", token) or token[:2] == "T#":
                found.append(token.upper() if token.upper() in WORDS else token)
            else:
                found.append(names.setdefault(token.upper(), chr(ord("a") + len(names) % 26)))
        text = " ".join(found)
        # Only what a program does: its declarations and block endings say nothing about a plant.
        if (":=" in found or "THEN" in found) and " AT %" not in text and text not in BOILERPLATE:
            yield text


#: The keys of a rung that hold the name of a value.
NAMES = ("tag", "name", "left", "right", "preset_ms", "source", "target")


def _shape(rung: dict[str, Any]) -> str:
    """A rung without its text, with its names replaced in order of appearance."""
    names: dict[str, str] = {}

    def walk(value: Any, key: str = "") -> Any:
        if isinstance(value, dict):
            items = cast(dict[str, Any], value).items()
            return {k: walk(v, k) for k, v in items if v is not None and k not in ("id", "comment")}
        if isinstance(value, list):
            return [walk(v) for v in cast(list[Any], value)]
        if isinstance(value, str) and key in NAMES:
            return names.setdefault(value, f"n{len(names)}")
        return value

    return json.dumps(walk(rung), sort_keys=True)


def _prompt_rungs() -> list[dict[str, Any]]:
    found = re.search(r"<example>\n(.*)\n</example>", CURRENT["agent"], re.DOTALL)
    assert found
    rungs: list[dict[str, Any]] = json.loads(found[1])["rungs"]
    return rungs


def test_there_are_programs_to_compare_with() -> None:
    assert len(SOURCES) > 20
    assert len(LADDERS) >= 6


@pytest.mark.parametrize("path", SOURCES, ids=lambda p: str(cast(Path, p).relative_to(ROOT)))
def test_no_statement_of_a_program_is_in_a_prompt(path: Path) -> None:
    theirs = set(_statements(path.read_text(encoding="utf-8")))
    example = re.search(r"<example>\n(.*)\n</example>", CURRENT["st"], re.DOTALL)
    assert example
    ours = set(_statements(example[1]))
    for rung in _prompt_rungs():
        ours |= set(_statements(rung.get("st") or ""))
    ours |= set(_statements("; ".join(re.findall(r"for example (.*?;)", CURRENT["agent"]))))
    assert len(ours) > 8
    assert not theirs & ours


@pytest.mark.parametrize("path", LADDERS, ids=lambda p: str(cast(Path, p).relative_to(ROOT)))
def test_no_rung_of_a_program_is_in_the_prompt(path: Path) -> None:
    theirs = {_shape(rung) for rung in json.loads(path.read_text(encoding="utf-8"))["rungs"]}
    assert not theirs & {_shape(rung) for rung in _prompt_rungs()} - COMMON_RUNGS


def test_the_comparison_finds_a_renamed_copy() -> None:
    copied = "IF NOT ESTOP OR STOP_PB THEN running := FALSE; END_IF; HMI_LEVEL := LEVEL / 100;"
    renamed = "IF NOT E1 OR S2 THEN latch := FALSE; END_IF; PRESSURE_HMI := AIR_PRESSURE / 100;"
    assert set(_statements(copied)) == set(_statements(renamed))
    assert "a := b / 100" in set(_statements(copied))
    # The line that made prompt v2 unfit for the benchmark.
    old = (PROMPTS / "v2.txt").read_text(encoding="utf-8")
    golden = (ROOT / "plants/tank-fill-drain/golden.st").read_text(encoding="utf-8")
    lines = "; ".join(re.findall(r'"st":"(.*?;)"', old))
    assert set(_statements(lines)) & set(_statements(golden))
