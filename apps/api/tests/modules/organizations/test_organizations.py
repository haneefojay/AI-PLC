"""organizations.v1 (docs/specs/organizations.md): teams, roles, invitations, the last owner."""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from ...conftest import Harness


def create_team(client: TestClient, name: str = "Water Works") -> dict[str, Any]:
    response = client.post("/v1/organizations", json={"name": name})
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


def invite(client: TestClient, org_id: str, email: str, role: str = "member") -> dict[str, Any]:
    response = client.post(
        f"/v1/organizations/{org_id}/invitations", json={"email": email, "role": role}
    )
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


def join(harness: Harness, owner: TestClient, org_id: str, email: str, role: str) -> TestClient:
    """Invite ``email`` with ``role`` and accept as a new verified user."""
    invite(owner, org_id, email, role)
    token = harness.token_from_last_mail(email)
    member = harness.user(email, name=email.split("@")[0].title())
    response = member.post("/v1/invitations/accept", json={"token": token})
    assert response.status_code == 200, response.text
    assert response.json()["role"] == role
    return member


def user_id(harness: Harness, client: TestClient) -> str:
    value: str = harness.me(client)["user"]["id"]
    return value


def test_create_and_rename_a_team(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    team = create_team(ada)
    assert team["role"] == "owner" and team["personal"] is False
    renamed = ada.patch(f"/v1/organizations/{team['id']}", json={"name": "  Pump Co  "})
    assert renamed.status_code == 200 and renamed.json()["name"] == "Pump Co"
    assert {"org.created", "org.renamed"} <= set(harness.audit_types())


def test_personal_organisations_cannot_be_renamed_or_shared(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    personal = harness.me(ada)["memberships"][0]["organization"]["id"]
    assert ada.patch(f"/v1/organizations/{personal}", json={"name": "X"}).status_code == 409
    response = ada.post(
        f"/v1/organizations/{personal}/invitations",
        json={"email": "bob@example.com", "role": "member"},
    )
    assert response.status_code == 409


def test_invitation_flow(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    team = create_team(ada)
    invitation = invite(ada, team["id"], "Bob@Example.com", "admin")
    assert invitation["role"] == "admin"
    mail = harness.last_mail("bob@example.com")
    assert "Water Works" in mail.text and "#token=" in mail.text

    listed = ada.get(f"/v1/organizations/{team['id']}/invitations").json()["items"]
    assert [item["id"] for item in listed] == [invitation["id"]]

    token = harness.token_from_last_mail("bob@example.com")
    bob = harness.user("bob@example.com", name="Bob")
    accepted = bob.post("/v1/invitations/accept", json={"token": token})
    assert accepted.status_code == 200
    assert accepted.json()["id"] == team["id"]
    assert bob.post("/v1/invitations/accept", json={"token": token}).status_code == 400

    members = ada.get(f"/v1/organizations/{team['id']}/members").json()["items"]
    assert sorted((m["email"], m["role"]) for m in members) == [
        ("ada@example.com", "owner"),
        ("bob@example.com", "admin"),
    ]
    assert ada.get(f"/v1/organizations/{team['id']}/invitations").json()["items"] == []
    assert {"org.invitation.created", "org.invitation.accepted"} <= set(harness.audit_types())


def test_an_invitation_is_for_its_address_only(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    team = create_team(ada)
    invite(ada, team["id"], "bob@example.com")
    token = harness.token_from_last_mail("bob@example.com")
    mallory = harness.user("mallory@example.com", name="Mallory")
    response = mallory.post("/v1/invitations/accept", json={"token": token})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_token"


def test_accepting_needs_a_verified_address(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    team = create_team(ada)
    invite(ada, team["id"], "bob@example.com")
    token = harness.token_from_last_mail("bob@example.com")
    bob = harness.user("bob@example.com", verified=False)
    response = bob.post("/v1/invitations/accept", json={"token": token})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "email_not_verified"


def test_expired_and_revoked_invitations_cannot_be_accepted(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    team = create_team(ada)
    invite(ada, team["id"], "bob@example.com")
    expired_token = harness.token_from_last_mail("bob@example.com")
    harness.sql("UPDATE invitations SET expires_at = now() - interval '1 second'")
    bob = harness.user("bob@example.com", name="Bob")
    assert bob.post("/v1/invitations/accept", json={"token": expired_token}).status_code == 400

    second = invite(ada, team["id"], "bob@example.com")
    revoked_token = harness.token_from_last_mail("bob@example.com")
    revoke = ada.delete(f"/v1/organizations/{team['id']}/invitations/{second['id']}")
    assert revoke.status_code == 204
    assert bob.post("/v1/invitations/accept", json={"token": revoked_token}).status_code == 400
    assert "org.invitation.revoked" in harness.audit_types()


def test_duplicate_invitations_and_existing_members_conflict(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    team = create_team(ada)
    invite(ada, team["id"], "bob@example.com")
    again = ada.post(
        f"/v1/organizations/{team['id']}/invitations",
        json={"email": "bob@example.com", "role": "member"},
    )
    assert again.status_code == 409
    self_invite = ada.post(
        f"/v1/organizations/{team['id']}/invitations",
        json={"email": "ada@example.com", "role": "member"},
    )
    assert self_invite.status_code == 409


def test_roles_decide_who_may_manage_members(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    team = create_team(ada)
    org = team["id"]
    admin = join(harness, ada, org, "admin@example.com", "admin")
    member = join(harness, ada, org, "member@example.com", "member")

    # Members manage nobody and see no invitations.
    assert member.get(f"/v1/organizations/{org}/invitations").status_code == 403
    denied = member.post(
        f"/v1/organizations/{org}/invitations", json={"email": "x@example.com", "role": "member"}
    )
    assert denied.status_code == 403
    assert member.patch(f"/v1/organizations/{org}", json={"name": "Mine"}).status_code == 403
    # Members can read the organisation and its members.
    assert member.get(f"/v1/organizations/{org}").json()["role"] == "member"
    assert member.get(f"/v1/organizations/{org}/members").status_code == 200

    # Admins manage members and admins, but not owners.
    member_id = user_id(harness, member)
    promote = admin.patch(f"/v1/organizations/{org}/members/{member_id}", json={"role": "admin"})
    assert promote.status_code == 200 and promote.json()["role"] == "admin"
    to_owner = admin.patch(f"/v1/organizations/{org}/members/{member_id}", json={"role": "owner"})
    assert to_owner.status_code == 403
    owner_invite = admin.post(
        f"/v1/organizations/{org}/invitations", json={"email": "o@example.com", "role": "owner"}
    )
    assert owner_invite.status_code == 403
    ada_id = user_id(harness, ada)
    assert admin.delete(f"/v1/organizations/{org}/members/{ada_id}").status_code == 403

    # Owners can do everything.
    assert (
        ada.patch(f"/v1/organizations/{org}/members/{member_id}", json={"role": "owner"}).json()[
            "role"
        ]
        == "owner"
    )
    assert "org.member.role_changed" in harness.audit_types()


def test_role_changes_take_effect_immediately(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    org = create_team(ada)["id"]
    bob = join(harness, ada, org, "bob@example.com", "admin")
    assert bob.get(f"/v1/organizations/{org}/invitations").status_code == 200
    bob_id = user_id(harness, bob)
    ada.patch(f"/v1/organizations/{org}/members/{bob_id}", json={"role": "member"})
    assert bob.get(f"/v1/organizations/{org}/invitations").status_code == 403


def test_the_last_owner_cannot_leave_or_be_demoted(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    org = create_team(ada)["id"]
    ada_id = user_id(harness, ada)
    leave = ada.delete(f"/v1/organizations/{org}/members/{ada_id}")
    assert leave.status_code == 409
    demote = ada.patch(f"/v1/organizations/{org}/members/{ada_id}", json={"role": "admin"})
    assert demote.status_code == 409

    bob = join(harness, ada, org, "bob@example.com", "owner")
    assert ada.delete(f"/v1/organizations/{org}/members/{ada_id}").status_code == 204
    assert ada.get(f"/v1/organizations/{org}").status_code == 404
    bob_id = user_id(harness, bob)
    assert bob.delete(f"/v1/organizations/{org}/members/{bob_id}").status_code == 409
    assert "org.member.left" in harness.audit_types()


def test_removing_a_member_ends_their_access(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    org = create_team(ada)["id"]
    bob = join(harness, ada, org, "bob@example.com", "member")
    assert bob.put("/v1/me/active-organization", json={"organization_id": org}).status_code == 200
    project = bob.post("/v1/projects", json={"name": "Bob's"}).json()

    bob_id = user_id(harness, bob)
    assert ada.delete(f"/v1/organizations/{org}/members/{bob_id}").status_code == 204
    assert bob.get(f"/v1/organizations/{org}").status_code == 404
    # The session falls back to Bob's personal organisation.
    assert bob.get(f"/v1/projects/{project['id']}").status_code == 404
    me = harness.me(bob)
    assert [m["organization"]["personal"] for m in me["memberships"]] == [True]
    assert "org.member.removed" in harness.audit_types()


def test_switching_the_active_organisation_rotates_the_session(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    org = create_team(ada)["id"]
    before = ada.cookies["zl_session"]
    response = ada.put("/v1/me/active-organization", json={"organization_id": org})
    assert response.status_code == 200
    assert response.json()["active_organization_id"] == org
    assert ada.cookies["zl_session"] != before
    assert harness.me(ada)["active_organization_id"] == org


def test_member_lists_paginate(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    org = create_team(ada)["id"]
    for name in ("bob", "carol"):
        join(harness, ada, org, f"{name}@example.com", "member")
    first = ada.get(f"/v1/organizations/{org}/members", params={"limit": 2}).json()
    assert len(first["items"]) == 2 and first["next_cursor"]
    second = ada.get(
        f"/v1/organizations/{org}/members", params={"limit": 2, "cursor": first["next_cursor"]}
    ).json()
    assert len(second["items"]) == 1 and second["next_cursor"] is None
    emails = {m["email"] for m in first["items"] + second["items"]}
    assert emails == {"ada@example.com", "bob@example.com", "carol@example.com"}
