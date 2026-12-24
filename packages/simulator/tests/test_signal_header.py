"""The live signal header equals every committed reference trace's header (run-events.md §4)."""

from __future__ import annotations

from pathlib import Path

import pytest

from aiplc_simulator.engine import signal_header
from aiplc_simulator.loader import load_plant
from aiplc_simulator.trace import Trace

PLANTS = Path(__file__).parents[3] / "plants"
REFERENCES = sorted(PLANTS.glob("*/reference/*.trace.json"))


def test_there_are_reference_traces() -> None:
    assert len(REFERENCES) >= 7


@pytest.mark.parametrize("path", REFERENCES, ids=lambda p: f"{p.parents[1].name}/{p.stem}")
def test_the_header_matches_the_stored_trace(path: Path) -> None:
    plant = load_plant(path.parents[1] / "plant.yaml", allow_rig_times=True)
    trace = Trace.model_validate_json(path.read_text(encoding="utf-8"))
    stored = [s.model_dump(mode="json", exclude={"values"}) for s in trace.signals]
    assert signal_header(plant, trace.scenario) == stored
