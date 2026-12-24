"""Who may approve a deployment, where, and what the approval covers (deploy-protocol.md §4)."""

from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import DBAPIError

from ...conftest import PASSWORD
from ..identity.test_auth import make_stale
from .conftest import OTHER, WEB_SECRET, Rig


def code(response: Any) -> str:
    return str(response.json()["error"]["code"])


def token(client: TestClient, deployment: dict[str, Any]) -> Any:
    return client.post(f"/v1/deployments/{deployment['id']}/approval-token")


@pytest.fixture
def requested(rig: Rig) -> tuple[TestClient, dict[str, Any], dict[str, Any]]:
    ada = rig.owner()
    target = rig.target(ada)
    return ada, target, rig.request(ada, rig.passed_run(ada)["id"], target["id"])


def test_an_approval_covers_what_the_review_showed(rig: Rig) -> None:
    ada = rig.owner()
    target = rig.target(ada)
    run = rig.passed_run(ada)
    bob = rig.member(ada, "bob@example.com")
    deployment = rig.request(bob, run["id"], target["id"])
    assert (deployment["status"], deployment["same_person"]) == ("requested", None)
    review = rig.review(ada, deployment["id"])
    assert review["deployment"]["program_name"] == "motor_control"
    assert review["deployment"]["program_sha256"] == run["program"]["sha256"]
    assert (review["same_person"], review["replaces"]) == (False, None)
    assert review["profile"]["name"] == "Motor bench"
    approved = rig.send_approval(ada, review).json()
    assert approved["status"] == "approved"
    assert approved["requested_by"]["display_name"] == "Bob"
    assert approved["approved_by"]["display_name"] == "Ada"
    assert approved["same_person"] is False
    history = rig.get(ada, deployment["id"])["history"]
    assert [entry["type"] for entry in history] == ["deployment.requested", "deployment.approved"]
    details = history[1]["details"]
    assert details["requested_by"] == deployment["requested_by"]["user_id"]
    assert (details["same_person"], details["mfa_method"]) == (False, "totp")
    assert "ip_address" not in history[1]


def test_the_same_person_may_do_both_and_it_is_said(
    rig: Rig, requested: tuple[TestClient, dict[str, Any], dict[str, Any]]
) -> None:
    ada, _, deployment = requested
    review = rig.review(ada, deployment["id"])
    assert review["same_person"] is True
    assert rig.send_approval(ada, review).json()["same_person"] is True
    assert rig.get(ada, deployment["id"])["history"][-1]["details"]["same_person"] is True


def test_only_at_the_rig(
    rig: Rig, requested: tuple[TestClient, dict[str, Any], dict[str, Any]]
) -> None:
    ada, target, deployment = requested
    path = f"/v1/deployments/{deployment['id']}/approval-token"
    away = rig.at(ada, ("192.168.1.20", 50000))
    assert code(away.post(path)) == "off_site"
    # A browser elsewhere that claims to be here: the web server adds where it really is.
    forged = away.post(path, headers={"X-Forwarded-For": "127.0.0.1, 192.168.1.20"})
    assert code(forged) == "off_site"
    # Next.js without the site's server passes a forged address on and proves nothing.
    for proof in ("", "guess", WEB_SECRET[:-1]):
        headers = {"X-Forwarded-For": "127.0.0.1", "X-Aiplc-Site-Proof": proof}
        assert code(ada.post(path, headers=headers)) == "off_site"
    local = ada.post(path, headers={"X-Forwarded-For": "::ffff:127.0.0.1"})
    assert local.status_code == 201
    review = rig.review(ada, deployment["id"])
    assert code(rig.send_approval(away, review)) == "off_site"
    assert away.get("/v1/site").json()["on_site"] is False
    assert ada.get("/v1/site").json() == {
        "site_id": "lab-rig",
        "on_site": True,
        "target_id": target["id"],
    }
    profile = {"profile": rig.profile}
    assert code(away.post("/v1/targets", json=profile)) == "off_site"
    assert code(away.post(f"/v1/targets/{target['id']}/versions", json=profile)) == "off_site"


def test_a_password_or_an_old_or_reused_code_is_refused(
    rig: Rig, requested: tuple[TestClient, dict[str, Any], dict[str, Any]]
) -> None:
    ada, _, deployment = requested
    totp, codes = rig.totps[id(ada.cookies)], rig.codes[id(ada.cookies)]
    make_stale(rig.harness)
    assert code(token(ada, deployment)) == "mfa_required"

    def prove(**proof: str) -> int:
        return ada.post("/v1/auth/reauthenticate", json=proof).status_code

    assert prove(password=PASSWORD) == 204
    assert code(token(ada, deployment)) == "mfa_required"
    now = totp.now()
    assert prove(code=now) == 204
    review = rig.review(ada, deployment["id"])
    make_stale(rig.harness)
    assert code(rig.send_approval(ada, review)) == "mfa_required", "asked again at the approval"
    assert prove(code=now) == 401
    assert prove(code=codes[0]) == 204
    assert rig.send_approval(ada, review).status_code == 202
    details = rig.get(ada, deployment["id"])["history"][-1]["details"]
    assert details["mfa_method"] == "recovery_code"
    make_stale(rig.harness)
    assert prove(code=codes[0]) == 401, "a recovery code works once"


def test_without_a_second_factor_it_has_to_be_set_up_first(
    rig: Rig, requested: tuple[TestClient, dict[str, Any], dict[str, Any]]
) -> None:
    ada, _, deployment = requested
    cid = rig.at(rig.member(ada, "cid@example.com", "admin"))
    assert code(token(cid, deployment)) == "mfa_setup_required"
    rig.prove(cid)
    assert token(cid, deployment).status_code == 201


def test_the_role_counts_at_the_moment_of_approval(
    rig: Rig, requested: tuple[TestClient, dict[str, Any], dict[str, Any]]
) -> None:
    ada, target, deployment = requested
    bob = rig.at(rig.member(ada, "bob@example.com"))
    rig.prove(bob)
    assert code(token(bob, deployment)) == "forbidden"
    assert code(bob.post("/v1/targets", json={"profile": rig.profile})) == "forbidden"
    versions = f"/v1/targets/{target['id']}/versions"
    assert code(bob.post(versions, json={"profile": rig.profile})) == "forbidden"

    cid = rig.at(rig.member(ada, "cid@example.com", "admin"))
    rig.prove(cid)
    review = rig.review(cid, deployment["id"])
    member = f"/v1/organizations/{rig.org_id}/members/{rig.harness.me(cid)['user']['id']}"
    assert ada.patch(member, json={"role": "member"}).status_code == 200
    assert code(rig.send_approval(cid, review)) == "forbidden"
    assert ada.delete(member).status_code == 204
    assert rig.send_approval(cid, review).status_code in (403, 404)
    assert rig.get(ada, deployment["id"])["status"] == "requested"


def test_a_token_is_for_one_person_one_session_and_one_use(
    rig: Rig, requested: tuple[TestClient, dict[str, Any], dict[str, Any]]
) -> None:
    ada, _, deployment = requested
    cid = rig.at(rig.member(ada, "cid@example.com", "admin"))
    rig.prove(cid)
    first = rig.review(ada, deployment["id"])
    assert code(rig.send_approval(cid, first)) == "approval_changed"
    second = rig.review(ada, deployment["id"])
    assert code(rig.send_approval(ada, first)) == "approval_changed", "asking again ends the first"
    for wrong in ({"program_name": "Motor_Control"}, {"program_version": 9}, {"at_rig": False}):
        assert rig.send_approval(ada, second, **wrong).status_code == 422
    rig.harness.sql("UPDATE deployment_approvals SET expires_at = now()")
    assert code(rig.send_approval(ada, second)) == "approval_changed"
    third = rig.review(ada, deployment["id"])
    assert rig.send_approval(ada, third).status_code == 202, "a wrong name did not use it up"
    assert rig.send_approval(ada, third).status_code == 409


def test_a_changed_target_or_an_old_request_needs_a_new_request(
    rig: Rig, requested: tuple[TestClient, dict[str, Any], dict[str, Any]]
) -> None:
    ada, target, deployment = requested
    review = rig.review(ada, deployment["id"])
    versions = f"/v1/targets/{target['id']}/versions"
    assert ada.post(versions, json={"profile": rig.profile}).status_code == 200, "no change"
    changed = ada.post(versions, json={"profile": {**rig.profile, "name": "Motor bench 2"}})
    assert (changed.status_code, changed.json()["version"]) == (201, 2)
    assert code(rig.send_approval(ada, review)) == "conflict"
    assert rig.get(ada, deployment["id"])["target_name"] == "Motor bench"

    late = rig.request(ada, deployment["run_id"], target["id"])
    review = rig.review(ada, late["id"])
    rig.harness.sql("ALTER TABLE deployments DISABLE TRIGGER USER")
    rig.harness.sql("UPDATE deployments SET expires_at = now() WHERE id = :id", id=late["id"])
    rig.harness.sql("ALTER TABLE deployments ENABLE TRIGGER USER")
    assert rig.get(ada, late["id"])["status"] == "expired"
    assert code(rig.send_approval(ada, review)) == "conflict"
    entries = rig.get(ada, late["id"])["history"]
    assert [e["type"] for e in entries] == ["deployment.requested", "deployment.expired"]
    assert entries[1]["actor"] is None


def test_two_approvals_at_once_give_one_deployment(rig: Rig) -> None:
    ada = rig.owner()
    target = rig.target(ada)
    project = rig.runs.project(ada)
    one = rig.request(ada, rig.passed_run(ada, project=project)["id"], target["id"])
    two = rig.request(ada, rig.passed_run(ada, OTHER, project)["id"], target["id"])
    reviews = [rig.review(ada, d["id"]) for d in (one, two)]
    with ThreadPoolExecutor(2) as pool:
        sent = [pool.submit(rig.send_approval, ada, review) for review in reviews]
        answers = [one.result() for one in sent]
    assert sorted(answer.status_code for answer in answers) == [202, 409]
    rows = rig.harness.sql("SELECT count(*) FROM deployments WHERE status = 'approved'")
    assert rows[0][0] == 1


def test_another_organisation_sees_nothing(
    rig: Rig, requested: tuple[TestClient, dict[str, Any], dict[str, Any]]
) -> None:
    _, target, deployment = requested
    eve = rig.at(rig.harness.user("eve@example.com"))
    rig.prove(eve)
    paths = [f"/v1/deployments/{deployment['id']}", f"/v1/targets/{target['id']}"]
    assert [eve.get(path).status_code for path in paths] == [404, 404]
    assert eve.get(f"{paths[1]}/status").status_code == 404
    assert [eve.post(f"{paths[0]}/{verb}").status_code for verb in ("stop", "approval-token")] == [
        404,
        404,
    ]
    assert eve.get("/v1/deployments").json()["items"] == []
    assert eve.get("/v1/targets").json()["items"] == []
    assert eve.get("/v1/audit", params={"entity": "deployment"}).json()["items"] == []
    assert eve.get("/v1/site").json()["target_id"] is None
    assert code(eve.post("/v1/targets", json={"profile": rig.profile})) == "conflict"
    assert rig.ask(eve, deployment["run_id"], target["id"]).status_code == 404


def test_what_was_approved_cannot_be_edited(
    rig: Rig, requested: tuple[TestClient, dict[str, Any], dict[str, Any]]
) -> None:
    ada, _, deployment = requested
    change: Callable[[str], Any] = lambda what: rig.harness.sql(what)  # noqa: E731
    for statement in (
        "UPDATE deployments SET status = 'running'",
        "UPDATE deployments SET status = 'approved'",
        "UPDATE deployments SET program_version = 2",
        "UPDATE target_versions SET version = 2",
    ):
        with pytest.raises(DBAPIError):
            change(statement)
    rig.approve(ada, deployment["id"])
    for statement in (
        "UPDATE deployments SET same_person = false",
        "UPDATE deployments SET approved_at = now()",
        "UPDATE deployments SET status = 'requested'",
        "UPDATE audit_events SET metadata = '{}'",
        "DELETE FROM audit_events",
    ):
        with pytest.raises(DBAPIError):
            change(statement)


def test_a_deleted_account_leaves_the_record(
    rig: Rig, requested: tuple[TestClient, dict[str, Any], dict[str, Any]]
) -> None:
    ada, _, _ = requested
    bob = rig.member(ada, "bob@example.com")
    run = rig.passed_run(ada)
    asked = rig.request(bob, run["id"], ada.get("/v1/site").json()["target_id"])
    rig.stop(ada, asked["id"])
    gone = rig.harness.me(bob)["user"]["id"]
    rig.harness.sql("DELETE FROM users WHERE id = :id", id=gone)
    found = rig.get(ada, asked["id"])
    assert found["requested_by"] == {"user_id": None, "display_name": None}
    assert found["stopped_by"]["display_name"] == "Ada"
