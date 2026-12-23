"""Write the web app's ladder fixtures: the reference models as ``GET /v1/programs/{id}/ladder``.

``apps/web/e2e/fixtures/ladder/`` holds each model with the source and source map of our compiler,
so the web tests never use hand-made Structured Text. Run it after a change to a reference model or
to the compiler: ``uv run python packages/ladder/tests/regen_web_fixtures.py``.
"""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path

from aiplc_ladder import compile_ladder, parse_ladder

ROOT = Path(__file__).parents[3]
FIXTURES = ROOT / "apps/web/e2e/fixtures/ladder"
MODELS = {
    "every-element": ROOT / "schemas/examples/ladder/valid-every-element.json",
    "batch-mixer": ROOT / "schemas/examples/ladder/valid-batch-mixer.json",
    "motor-start-stop": ROOT / "plants/motor-start-stop/golden.ladder.json",
    "tank-fill-drain": ROOT / "plants/tank-fill-drain/golden.ladder.json",
    "wastewater-sbr": ROOT / "plants/wastewater-sbr/golden.ladder.json",
}


def fixture(name: str) -> str:
    model = parse_ladder(json.loads(MODELS[name].read_text(encoding="utf-8")))
    compiled = compile_ladder(model)
    document = {
        "program_id": "00000000-0000-4000-8000-000000000004",
        "source_kind": "ladder",
        "ladder": model.model_dump(mode="json"),
        "source": compiled.source,
        "source_map": [asdict(lines) for lines in compiled.source_map],
    }
    return json.dumps(document, indent=2) + "\n"


if __name__ == "__main__":
    FIXTURES.mkdir(parents=True, exist_ok=True)
    for fixture_name in MODELS:
        (FIXTURES / f"{fixture_name}.json").write_text(fixture(fixture_name), encoding="utf-8")
