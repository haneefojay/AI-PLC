"""The rig's documents follow its plant definition (hardware/wastewater-rig, profile.yaml)."""

from __future__ import annotations

import re
import runpy
from pathlib import Path

import yaml

from aiplc_simulator.loader import load_plant
from aiplc_simulator.safety import rule_ids

ROOT = Path(__file__).parents[3]
RIG = ROOT / "hardware/wastewater-rig"
PLANT = load_plant(ROOT / "plants/wastewater-sbr/plant.yaml")


def test_the_io_map_is_generated_from_the_plant() -> None:
    script = runpy.run_path(str(Path(__file__).with_name("regen_rig_docs.py")))
    stored = (RIG / "io-map.md").read_text(encoding="utf-8")
    assert stored == script["io_map"](PLANT.spec), "run regen_rig_docs.py"


def test_the_profile_names_every_tag_and_no_pin_or_address() -> None:
    text = (ROOT / "plants/wastewater-sbr/profile.yaml").read_text(encoding="utf-8")
    profile = yaml.safe_load(text)
    assert profile["status"] == "draft"
    assert profile["plant"] == PLANT.id
    assert list(profile["pins"]) == [point.tag for point in PLANT.spec.io]
    assert set(profile["pins"].values()) == {None}, (
        "pins come from the circuit diagram, not from us"
    )
    assert "%" not in text


def test_the_control_rules_name_real_checks() -> None:
    text = (RIG / "control-rules.md").read_text(encoding="utf-8")
    known = {a.id for a in PLANT.spec.assertions}
    known |= {rule for s in PLANT.spec.scenarios for rule in rule_ids(PLANT.spec, s)}
    named = set(re.findall(r"`(A\d+|SR-[A-Z0-9-]+)`", text))
    assert named <= known
    # Every check that is not about plain operation (START, STOP, timings) backs a written rule.
    assert {a.id for a in PLANT.spec.assertions} - named == {"A12", "A21", "A22", "A25"}
    assert "%IX" not in text
    assert "%QX" not in text
