"""What can be asked for (deploy-protocol.md §1 and §2)."""

from __future__ import annotations

import copy
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.exc import DBAPIError

from aiplc_core.modules.deployments import SiteLockedError

from ..runs.conftest import write_rig_plant
from .conftest import OTHER, PLANT, SOURCE, Rig


def reasons(response: Any) -> set[str]:
    assert response.status_code == 422, response.text
    error = response.json()["error"]
    assert error["code"] == "not_deployable"
    return {detail["reason"] for detail in error["details"]}


def test_only_a_passed_run_of_this_program_on_this_plant(rig: Rig) -> None:
    ada = rig.owner()
    target = rig.target(ada)
    project = rig.runs.project(ada)
    program = rig.runs.program(ada, project, SOURCE)
    run = rig.runs.create(ada, program["id"], plant_id=PLANT)
    assert reasons(rig.ask(ada, run["id"], target["id"])) == {"run_not_passed"}
    rig.verdict(run["id"], "failed")
    assert reasons(rig.ask(ada, run["id"], target["id"])) == {"run_not_passed"}

    stray = rig.passed_run(ada, SOURCE.replace("%QX0.0", "%QX0.7"))
    assert reasons(rig.ask(ada, stray["id"], target["id"])) == {"io_mismatch"}
    unread = rig.passed_run(ada, "{external}\n" + SOURCE)
    assert reasons(rig.ask(ada, unread["id"], target["id"])) == {"io_mismatch"}
    assert rig.harness.sql("SELECT count(*) FROM deployments")[0][0] == 0


def test_a_plant_with_scaled_times_does_not_stand_for_hardware(rig: Rig, rig_plants: Path) -> None:
    ada = rig.owner()
    target = rig.target(ada)
    run = rig.passed_run(ada)
    write_rig_plant(rig_plants)  # now another plant has the real times of this one
    registry = rig.harness.app.state.modules.plants.registry
    del registry._plants  # as after a restart
    assert reasons(rig.ask(ada, run["id"], target["id"])) == {"wrong_plant"}
    response = ada.post(
        f"/v1/targets/{target['id']}/versions", json={"profile": {**rig.profile, "name": "New"}}
    )
    assert response.status_code == 422


def test_a_changed_plant_needs_a_new_run(rig: Rig) -> None:
    ada = rig.owner()
    target = rig.target(ada)
    run = rig.passed_run(ada)
    rig.harness.sql("ALTER TABLE runs DISABLE TRIGGER USER")
    rig.harness.sql("UPDATE runs SET plant_version = repeat('0', length(plant_version))")
    rig.harness.sql("ALTER TABLE runs ENABLE TRIGGER USER")
    assert reasons(rig.ask(ada, run["id"], target["id"])) == {"plant_changed"}


def test_a_board_with_blank_pins_gets_no_program(rig: Rig) -> None:
    ada = rig.owner()
    rig.profile["board"]["type"] = "arduino-mega-2560"
    target = rig.target(ada)
    assert "START_PB.pin" in target["blank_values"] or target["blank_values"]
    assert reasons(rig.ask(ada, rig.passed_run(ada)["id"], target["id"])) == {"blank_values"}


def test_a_profile_must_match_its_plant(rig: Rig) -> None:
    ada = rig.owner()

    def refused(**changes: Any) -> None:
        profile = {**copy.deepcopy(rig.profile), **changes}
        response = ada.post("/v1/targets", json={"profile": profile})
        assert response.status_code == 422, response.text
        assert response.json()["error"]["details"]

    refused(plant="no-such-plant")
    refused(points=rig.profile["points"][:-1])
    refused(runtime_url="https://evil.example")
    rig.target(ada)
    assert ada.post("/v1/targets", json={"profile": rig.profile}).status_code == 409


def test_the_database_refuses_what_the_code_would_forget(rig: Rig) -> None:
    ada = rig.owner()
    target = rig.target(ada)
    run = rig.passed_run(ada)
    rig.request(ada, run["id"], target["id"])
    columns = (
        "organization_id, project_id, target_id, target_version_id, program_id, program_name,"
        " program_version, program_sha256, run_id, status, requested_at, expires_at"
    )
    copied = (
        f"INSERT INTO deployments (id, {columns})"  # noqa: S608 - no input
        f" SELECT gen_random_uuid(), {columns} FROM deployments"
    )
    rig.harness.sql(copied + " LIMIT 1")  # the same request again is allowed
    for wrong in (
        copied.replace(" status, requested_at, expires_at FROM", " 'approved', now(), now() FROM"),
        copied.replace(
            "program_sha256, run_id, status, requested_at, expires_at FROM",
            "repeat('0', 64), run_id, status, requested_at, expires_at FROM",
        ),
    ):
        with pytest.raises(DBAPIError):
            rig.harness.sql(wrong)
    rig.verdict(run["id"], "failed")
    with pytest.raises(DBAPIError):
        rig.harness.sql(copied + " LIMIT 1")


def test_lists_and_the_audit_trail(rig: Rig) -> None:
    ada = rig.owner()
    target = rig.target(ada)
    first, second = rig.passed_run(ada), rig.passed_run(ada, OTHER)
    one = rig.request(ada, first["id"], target["id"])
    two = rig.request(ada, second["id"], target["id"])
    page = ada.get("/v1/deployments", params={"limit": 1}).json()
    assert [d["id"] for d in page["items"]] == [two["id"]]
    rest = ada.get("/v1/deployments", params={"cursor": page["next_cursor"]}).json()
    assert [d["id"] for d in rest["items"]] == [one["id"]]
    mine = ada.get("/v1/deployments", params={"project_id": one["project_id"]}).json()["items"]
    assert [d["id"] for d in mine] == [one["id"]]

    def trail(**params: str) -> list[str]:
        response = ada.get("/v1/audit", params=params)
        assert response.status_code == 200, response.text
        return [entry["type"] for entry in response.json()["items"]]

    assert trail(entity="deployment") == ["deployment.requested"] * 2
    assert trail(entity="deployment", deployment_id=one["id"]) == ["deployment.requested"]
    assert trail(entity="target") == ["target.registered"]
    assert ada.get("/v1/audit").status_code == 422
    assert ada.get("/v1/audit", params={"entity": "auth"}).status_code == 422
    wrong = {"entity": "target", "deployment_id": one["id"]}
    assert ada.get("/v1/audit", params=wrong).status_code == 422


def test_one_worker_serves_a_site(rig: Rig) -> None:
    rig.portal.call(rig.worker.acquire)
    other = copy.copy(rig.worker)
    with pytest.raises(SiteLockedError):
        rig.portal.call(other.acquire)
    rig.portal.call(rig.worker.release)
    rig.portal.call(other.acquire)
    rig.portal.call(other.release)


@pytest.mark.parametrize("action", ["register", "request", "approve", "stop"])
def test_platform_staff_cannot_operate_the_rig(rig: Rig, action: str) -> None:
    owner = rig.owner()
    target = rig.target(owner)
    run = rig.passed_run(owner)
    deployment = rig.request(owner, run["id"], target["id"])
    review = rig.review(owner, deployment["id"])
    rig.harness.sql(
        "INSERT INTO platform_staff(user_id,role,granted_at,granted_by) "
        "SELECT id,'administrator',now(),'operator' FROM users WHERE email='ada@example.com'"
    )
    actions = {
        "register": lambda: owner.post("/v1/targets", json={"profile": rig.profile}),
        "request": lambda: rig.ask(owner, run["id"], target["id"]),
        "approve": lambda: rig.send_approval(owner, review),
        "stop": lambda: owner.post(f"/v1/deployments/{deployment['id']}/stop"),
    }
    response = actions[action]()
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden"


def test_pending_personal_deployment_prevents_account_deletion(rig: Rig) -> None:
    owner = rig.at(rig.harness.user("owner@example.com"))
    rig.prove(owner)
    target = rig.target(owner)
    run = rig.passed_run(owner)
    rig.request(owner, run["id"], target["id"])
    assert owner.delete("/v1/me").status_code == 409
    assert owner.get("/v1/me").status_code == 200
