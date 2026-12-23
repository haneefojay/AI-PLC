"""The simulation tables of docs/evaluation/codesys-import.md give what the programs really do.

Someone follows them by hand in CODESYS, so a wrong expected value would look like a bad export. The
motor file is the hand-written ST; its ladder stands in for it here, and the integration test runs
the exported file itself on the real compiler.
"""

from __future__ import annotations

import json

import pytest

from aiplc_ladder import parse_ladder
from aiplc_ladder.testing import LadderInterpreter

from .samples import ROOT, checklist_steps

SCAN_MS = 20


@pytest.mark.parametrize("slower_by_s", [0, 4])
@pytest.mark.parametrize(
    ("plant_id", "steps"),
    [("motor-start-stop", 11), ("tank-fill-drain", 11), ("wastewater-sbr", 9)],
)
def test_every_step_gives_the_expected_outputs(plant_id: str, steps: int, slower_by_s: int) -> None:
    """Also for someone who needs longer than the table says."""
    path = ROOT / "plants" / plant_id / "golden.ladder.json"
    model = parse_ladder(json.loads(path.read_text(encoding="utf-8")))
    interpreter = LadderInterpreter(model)
    outputs = {p.tag: False if p.type == "BOOL" else 0 for p in model.io if p.direction == "output"}
    inputs: dict[str, bool | int] = {
        p.tag: False if p.type == "BOOL" else 0 for p in model.io if p.direction == "input"
    }
    table = checklist_steps(model.name)
    assert len(table) == steps
    assert table[0][1] == table[0][3] == {}
    now = 0
    for number, given, wait_s, expected in table:
        assert set(given) <= set(inputs) and set(expected) <= set(outputs), number
        inputs |= given
        seen = outputs
        # Step 6 of the wastewater table shows the aeration, which lasts 3 s; the table says so.
        extra = 0 if (plant_id, number) in {("wastewater-sbr", "6")} else slower_by_s
        for _ in range((wait_s + extra) * 1000 // SCAN_MS):
            seen = interpreter.scan(inputs, now)
            now += SCAN_MS
        assert {tag: seen[tag] for tag in outputs} == {**outputs, **expected}, number
