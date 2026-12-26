"""Exercise proposal through Taskiq, optimistic editing, confirmation and run pinning."""

import json
from collections.abc import MutableMapping
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from aiplc_agent.engine import EXAMPLE
from aiplc_agent.tools.propose_plant import scripted_proposal, sorting_spec
from aiplc_core.modules.agent.bench import bench
from aiplc_simulator.composer import PlantComposer
from aiplc_simulator.testing import run_soft

from .conftest import Runs, RunsHarness


def sorting_run(r: RunsHarness[Any], c: TestClient) -> str:
    r.harness.settings.ai_fake = True
    project = r.project(c)
    base = f"/v1/projects/{project}"
    path = base + "/plant"
    spec = sorting_spec()
    response = c.patch(base + "/spec", json={"revision": 0, "draft": spec})
    assert response.status_code == 200, response.text
    version = c.post(base + "/spec/confirm", json={"revision": 1})
    assert version.status_code == 200, version.text
    spec_id = version.json()["id"]
    assert c.get(path).json()["status"] == "empty"
    assert c.get("/v1/plant-components").json()["maxItems"] == 32
    r.harness.queue.set_context(SimpleNamespace(agent=r.harness.app.state.modules.agent))
    proposal = c.post(path + "/propose", json={"revision": 0, "spec_version_id": spec_id})
    assert proposal.status_code == 202, proposal.text
    draft = c.get(path).json()
    assert draft["status"] == "draft", draft
    detail = draft["detail"]
    assert all(rule["fixed"] for rule in detail["safety_rules"])
    body = dict(mode="agent", spec_version_id=spec_id, plant_id=detail["definition"]["id"])
    assert c.post("/v1/runs", json=body).status_code == 404
    parts = draft["components"]
    parts[0]["params"]["period_s"] = -1
    edit = dict(revision=draft["revision"], components=parts)
    assert c.patch(path, json=edit).status_code == 422
    parts[0]["params"]["period_s"] = 1.6
    saved = c.patch(path, json=edit)
    assert saved.status_code == 200, saved.text
    assert c.patch(path, json=edit).status_code == 409
    locked = c.post(path + "/confirm", json={"revision": saved.json()["revision"]}).json()
    assert locked["status"] == "confirmed"
    assert c.patch(path, json={**edit, "revision": locked["revision"]}).status_code == 409
    response = c.post("/v1/runs", json=body)
    assert response.status_code == 202, response.text
    run = response.json()
    assert run["verification_level"] == "composed_plant"
    assert run["plant_version"] == locked["detail"]["version"]
    return str(run["id"])


def test_confirmation(runs_harness: Runs) -> None:
    r = runs_harness
    c = r.harness.user("composer@example.com")
    other = r.harness.user("outside@example.com")
    run_id = sorting_run(r, c)
    project = c.get(f"/v1/runs/{run_id}").json()["project_id"]
    base = f"/v1/projects/{project}"
    assert other.get(base + "/plant").status_code == 404
    locked = c.get(base + "/plant").json()
    pinned = locked["detail"]
    query = {"plant_id": pinned["definition"]["id"]}
    bench_path = f"{base}/spec/versions/{locked['spec_version_id']}/bench"
    assert other.get(bench_path, params=query).status_code == 404

    # A later specification and proposal must leave the original run reproducible.
    revision = c.get(base + "/spec").json()["revision"]
    later = c.post(base + "/spec/confirm", json={"revision": revision}).json()["id"]
    proposal = {"revision": locked["revision"], "spec_version_id": later}
    assert c.post(base + "/plant/propose", json=proposal).status_code == 202
    assert c.get(base + "/plant").json()["status"] == "draft"
    assert c.get(bench_path, params=query).json() == pinned
    assert c.get(f"{base}/spec/versions/{later}/bench", params=query).status_code == 404


def test_failed_proposal(runs_harness: Runs, monkeypatch: pytest.MonkeyPatch) -> None:
    r = runs_harness
    c = r.harness.user("failure@example.com")
    agent = r.harness.app.state.modules.agent
    r.harness.settings.ai_fake = True
    r.harness.queue.set_context(SimpleNamespace(agent=agent))

    def invalid_proposal(_payload: str) -> str:
        return '{"components":[]}'

    monkeypatch.setattr(agent, "fixture", invalid_proposal)
    base = f"/v1/projects/{r.project(c)}"
    c.patch(base + "/spec", json={"revision": 0, "draft": EXAMPLE})
    version = c.post(base + "/spec/confirm", json={"revision": 1}).json()
    assert (
        c.post(
            base + "/plant/propose", json={"revision": 0, "spec_version_id": version["id"]}
        ).status_code
        == 202
    )
    assert c.get(base + "/plant").json()["status"] == "failed"


@pytest.mark.parametrize("working", [True, False])
def test_sorting_discriminates(working: bool) -> None:
    def controller(
        inputs: dict[str, bool | int], memory: MutableMapping[str, object]
    ) -> dict[str, bool | int]:
        running = bool(inputs["START"] or memory.get("running")) and not inputs["ESTOP"]
        memory["running"] = running
        return {"MOTOR": running, "DIVERT": working and running and bool(inputs["EYE"])}

    plant = PlantComposer.compose(
        bench(sorting_spec()), "composed-test", json.loads(scripted_proposal())["components"]
    )
    assert len(plant.spec.faults) == 1
    for scenario in plant.spec.scenarios:
        trace = run_soft(plant, scenario.id, controller)
        assert trace.signal("EYE").source == "plant"
        if scenario.id == "normal" and not working:
            assert trace.outcome == "failed"
            assert trace.result("A3").status == "failed"
        else:
            assert trace.outcome == "passed"
