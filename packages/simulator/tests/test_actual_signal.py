"""The exact port-to-state pairs behind ``actual_signal`` hold on real traces (trace-format.md §7).

For every pair in ``EXACT_PORT_STATES``, the tag must equal its state signal at every sample of
every committed reference trace of a scenario without faults. This catches an inversion or a lag
between a component's state and the input it drives before a viewer draws the wrong ghost.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from aiplc_simulator.engine import EXACT_PORT_STATES, exact_state_bindings
from aiplc_simulator.loader import load_plant
from aiplc_simulator.trace import Trace

PLANTS = Path(__file__).parents[3] / "plants"


def _unfaulted_references() -> list[tuple[str, Path]]:
    found: list[tuple[str, Path]] = []
    for plant_dir in sorted(p for p in PLANTS.iterdir() if (p / "plant.yaml").is_file()):
        plant = load_plant(plant_dir / "plant.yaml", allow_rig_times=True)
        for scenario in plant.spec.scenarios:
            path = plant_dir / "reference" / f"{scenario.id}.trace.json"
            if not scenario.faults and path.is_file():
                found.append((plant_dir.name, path))
    return found


REFERENCES = _unfaulted_references()


def test_there_are_unfaulted_references_with_exact_pairs() -> None:
    bindings = {
        name: exact_state_bindings(load_plant(PLANTS / name / "plant.yaml").spec)
        for name, _ in REFERENCES
    }
    assert any(bindings.values()), "no plant exercises an exact pair; the proof would be empty"


@pytest.mark.parametrize(
    ("plant_id", "path"), REFERENCES, ids=[f"{p}/{f.stem}" for p, f in REFERENCES]
)
def test_tags_equal_their_exact_state_signal(plant_id: str, path: Path) -> None:
    spec = load_plant(PLANTS / plant_id / "plant.yaml").spec
    trace = Trace.model_validate_json(path.read_text(encoding="utf-8"))
    for tag, state in exact_state_bindings(spec).items():
        tag_values = trace.signal(tag).values
        state_values = trace.signal(state).values
        pairs = enumerate(zip(tag_values, state_values, strict=True))
        mismatches = [k for k, (a, b) in pairs if a != b]
        assert not mismatches, f"{tag} differs from {state} at samples {mismatches[:5]}"


def test_only_switch_outputs_are_exact() -> None:
    assert EXACT_PORT_STATES == {("level_switch", "output"): "active"}
