"""P5 verification through the real compiler and sandbox, without live AI spend."""

import os

import pytest

from .conftest import RealRuns

pytestmark = pytest.mark.integration


@pytest.mark.parametrize("plant", [None, "tank-fill-drain"])
def test_verify_confirmed_spec(real_runs: RealRuns, plant: str | None) -> None:
    h = real_runs.harness
    h.settings.ai_fake = True
    client = h.user("confirm@example.com")
    route = f"/v1/projects/{real_runs.project(client)}/spec"
    for revision, message in enumerate(
        ["Start a tank cycle" if plant else "Start a conveyor", "Yes"]
    ):
        stream = client.post(route + "/messages", json={"revision": revision, "message": message})
        assert '"done"' in stream.text, stream.text
    version = client.post(route + "/confirm", json={"revision": 2})
    assert version.status_code == 200, version.text
    response = client.post(
        "/v1/runs",
        json={"mode": "agent", "spec_version_id": version.json()["id"], "plant_id": plant},
    )
    assert response.status_code == 202, response.text
    run = response.json()["id"]
    real_runs.execute(run)
    report = client.get(f"/v1/runs/{run}/report").json()
    assert report["verification_level"] == ("reference_plant" if plant else "specification")
    assert report["status"] == "passed", report
    assert all(any(a["fixed"] for a in s["assertions"]) for s in report["scenarios"])
    tools = client.get(f"/v1/runs/{run}/agent-log").json()["tools"]
    scheduled = [t for t in tools if t["tool"] == "inject_fault"]
    assert bool(scheduled) == bool(plant)
    assert sum(t["type"] == "tool_result" for t in scheduled) * 2 == len(scheduled)


@pytest.mark.skipif(
    os.getenv("AIPLC_LIVE_AGENT_SMOKE") != "1" or bool(os.getenv("CI")),
    reason="Paid provider smoke requires explicit local opt-in",
)
def test_live_tank(real_runs: RealRuns) -> None:
    """Exercise real generation on the same confirmed tank fixture used in CI."""
    h = real_runs.harness
    client = h.user("smoke@example.com")
    path = f"/v1/projects/{real_runs.project(client)}/spec"
    h.settings.ai_fake = True
    for i, msg in enumerate(("Cycle a tank", "Yes")):
        response = client.post(path + "/messages", json={"revision": i, "message": msg})
        assert '"done"' in response.text
    version = client.post(path + "/confirm", json={"revision": 2}).json()
    h.settings.ai_fake = False
    response = client.post(
        "/v1/runs",
        json={"mode": "agent", "plant_id": "tank-fill-drain", "spec_version_id": version["id"]},
    )
    run = response.json()["id"]
    real_runs.execute(run)
    report = client.get(f"/v1/runs/{run}/report").json()
    assert report["status"] == "passed", report["failure_category"]
    assert client.get(f"/v1/runs/{run}/agent-log").json()["usage"]
