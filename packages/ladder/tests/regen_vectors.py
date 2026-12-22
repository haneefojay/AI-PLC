"""Recompute ``schemas/examples/ladder-vectors/power-flow.json`` from the inputs it lists.

Run it after a deliberate change to the evaluation rules (``ladder-model.md`` section 2):
``uv run python packages/ladder/tests/regen_vectors.py``. The integration suite checks the same
inputs on the pinned compiler, so a wrong interpreter cannot quietly rewrite the vectors.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from aiplc_ladder import parse_ladder
from aiplc_ladder.testing import LadderInterpreter

EXAMPLES = Path(__file__).parents[3] / "schemas/examples"
VECTORS = EXAMPLES / "ladder-vectors/power-flow.json"


def recompute(document: dict[str, Any]) -> dict[str, Any]:
    cases: list[dict[str, Any]] = []
    for case in document["cases"]:
        model = parse_ladder(json.loads((EXAMPLES / "ladder" / case["ladder"]).read_text()))
        interpreter = LadderInterpreter(model)
        scans: list[dict[str, Any]] = []
        for index, scan in enumerate(case["scans"]):
            interpreter.scan(scan["inputs"], index * case["step_ms"])
            scans.append(
                {
                    "inputs": scan["inputs"],
                    "power": dict(interpreter.power),
                    "values": dict(interpreter.values),
                }
            )
        cases.append({**case, "scans": scans})
    return {**document, "cases": cases}


def write(document: dict[str, Any]) -> str:
    """JSON with one scan per line, so a diff shows which scan changed."""
    cases: list[str] = []
    for case in document["cases"]:
        head = "".join(
            f"      {json.dumps(key)}: {json.dumps(case[key])},\n"
            for key in ("name", "ladder", "step_ms")
        )
        scans = ",\n".join(f"        {json.dumps(scan)}" for scan in case["scans"])
        cases.append(f'    {{\n{head}      "scans": [\n{scans}\n      ]\n    }}')
    joined = ",\n".join(cases)
    return f'{{\n  "version": {document["version"]},\n  "cases": [\n{joined}\n  ]\n}}\n'


if __name__ == "__main__":
    VECTORS.write_text(write(recompute(json.loads(VECTORS.read_text()))))
