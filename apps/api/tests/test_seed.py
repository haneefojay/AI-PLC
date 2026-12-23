"""The demonstration's hand-written programs are the ones its plant names (docs/guides/demo.md)."""

from __future__ import annotations

from aiplc_api.seed import ROOT, RUN_DEMOS
from aiplc_simulator.loader import load_plant


def test_each_demo_has_a_golden_program_and_one_that_fails_a_named_check() -> None:
    for demo in RUN_DEMOS:
        plant = load_plant(ROOT / "plants" / demo.plant / "plant.yaml")
        (golden, _), (bad, _) = demo.programs
        programs = plant.spec.reference
        assert programs is not None
        assert golden == programs.golden
        assert [entry.fails for entry in programs.known_bad if entry.file == bad] != []


def test_the_wastewater_demo_opens_with_the_failed_turbidity_sensor() -> None:
    demo = RUN_DEMOS[0]
    assert demo.plant == "wastewater-sbr"
    plant = load_plant(ROOT / "plants" / demo.plant / "plant.yaml")
    assert plant.spec.reference is not None
    named = {entry.file: entry for entry in plant.spec.reference.known_bad}[demo.programs[1][0]]
    assert (named.fails, named.scenario) == ("A15", "turbidity-fails-low")
