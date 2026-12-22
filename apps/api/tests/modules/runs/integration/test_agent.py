"""Agent runs through the real compiler and sandbox, with the scripted model (no AI spend)."""

from __future__ import annotations

import pytest

from .conftest import RealRuns, confirm_and_start

pytestmark = pytest.mark.integration

MOTOR, TANK = "motor-start-stop", "tank-fill-drain"


@pytest.mark.parametrize(
    ("message", "plant", "rounds"),
    [
        ("Start a conveyor", None, 1),
        ("Start a conveyor. The first attempt fails", None, 2),
        ("A batch mixer: fill, heat, mix and drain", None, 1),
        ("Start a motor", MOTOR, 1),
        ("Start a tank cycle", TANK, 1),
        ("Start a tank cycle. The first attempt fails", TANK, 2),
    ],
)
def test_a_ladder_is_verified_and_repaired(
    real_runs: RealRuns, message: str, plant: str | None, rounds: int
) -> None:
    h = real_runs.harness
    h.settings.ai_fake = True
    client = h.user("confirm@example.com")
    run = confirm_and_start(real_runs, client, message, plant)
    real_runs.execute(run)
    report = client.get(f"/v1/runs/{run}/report").json()
    assert report["verification_level"] == ("reference_plant" if plant else "specification")
    assert report["status"] == "passed", report
    assert all(any(a["fixed"] for a in s["assertions"]) for s in report["scenarios"])
    attempts = client.get(f"/v1/runs/{run}/rounds").json()
    assert [bool(a["failures"]) for a in attempts] == [True] * (rounds - 1) + [False]
    assert all(a["compile"]["ok"] for a in attempts)
    program = client.get(f"/v1/programs/{report['program']['id']}/ladder").json()
    assert program["source_kind"] == "ladder"
    tools = client.get(f"/v1/runs/{run}/agent-log").json()["tools"]
    scheduled = [t for t in tools if t["tool"] == "inject_fault"]
    assert bool(scheduled) == bool(plant)
    assert sum(t["type"] == "tool_result" for t in scheduled) * 2 == len(scheduled)
