"""projects.v1 (docs/specs/projects.md): CRUD in the active organisation, archive, pagination."""

from __future__ import annotations

from ...conftest import Harness


def test_create_get_and_update_a_project(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    created = ada.post("/v1/projects", json={"name": "  Tank fill  ", "description": "Two tanks"})
    assert created.status_code == 201
    project = created.json()
    assert project["name"] == "Tank fill"
    assert project["description"] == "Two tanks"
    assert project["organization_id"] == harness.me(ada)["active_organization_id"]
    assert project["archived_at"] is None

    assert ada.get(f"/v1/projects/{project['id']}").json() == project

    renamed = ada.patch(f"/v1/projects/{project['id']}", json={"name": "Tank drain"}).json()
    assert renamed["name"] == "Tank drain" and renamed["description"] == "Two tanks"
    cleared = ada.patch(f"/v1/projects/{project['id']}", json={"description": "  "}).json()
    assert cleared["description"] is None and cleared["name"] == "Tank drain"
    nulled = ada.patch(f"/v1/projects/{project['id']}", json={"description": None}).json()
    assert nulled["description"] is None


def test_validation(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    assert ada.post("/v1/projects", json={"name": ""}).status_code == 422
    assert ada.post("/v1/projects", json={"name": "x" * 121}).status_code == 422
    assert (
        ada.post("/v1/projects", json={"name": "ok", "description": "x" * 2001}).status_code == 422
    )


def test_archive_makes_a_project_read_only_and_restore_undoes_it(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    project = ada.post("/v1/projects", json={"name": "Old"}).json()

    archived = ada.post(f"/v1/projects/{project['id']}/archive")
    assert archived.status_code == 200 and archived.json()["archived_at"] is not None
    again = ada.post(f"/v1/projects/{project['id']}/archive").json()
    assert again["archived_at"] == archived.json()["archived_at"]  # idempotent

    edit = ada.patch(f"/v1/projects/{project['id']}", json={"name": "New"})
    assert edit.status_code == 409
    assert ada.get("/v1/projects").json()["items"] == []
    listed = ada.get("/v1/projects", params={"status": "archived"}).json()["items"]
    assert [p["id"] for p in listed] == [project["id"]]

    restored = ada.post(f"/v1/projects/{project['id']}/restore")
    assert restored.status_code == 200 and restored.json()["archived_at"] is None
    assert ada.post(f"/v1/projects/{project['id']}/restore").status_code == 200


def test_list_is_newest_first_with_cursor_pagination_and_search(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    names = ["Pump 1", "Pump 2", "Mixer", "Pump 3", "Pump_x 100%"]
    ids = [ada.post("/v1/projects", json={"name": name}).json()["id"] for name in names]

    page = ada.get("/v1/projects", params={"limit": 2}).json()
    collected = [p["id"] for p in page["items"]]
    while page["next_cursor"]:
        page = ada.get("/v1/projects", params={"limit": 2, "cursor": page["next_cursor"]}).json()
        collected += [p["id"] for p in page["items"]]
    assert collected == list(reversed(ids))

    found = ada.get("/v1/projects", params={"q": "pump"}).json()["items"]
    assert [p["name"] for p in found] == ["Pump_x 100%", "Pump 3", "Pump 2", "Pump 1"]
    # LIKE wildcards in the query are matched literally.
    assert [p["name"] for p in ada.get("/v1/projects", params={"q": "_x 1"}).json()["items"]] == [
        "Pump_x 100%"
    ]
    assert ada.get("/v1/projects", params={"q": "%"}).json()["items"][0]["name"] == "Pump_x 100%"


def test_bad_cursor_and_limit_are_rejected(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    assert ada.get("/v1/projects", params={"limit": 0}).status_code == 422
    assert ada.get("/v1/projects", params={"limit": 101}).status_code == 422
    assert ada.get("/v1/projects", params={"cursor": "not-a-cursor"}).status_code == 422


def test_every_member_can_work_on_projects(harness: Harness) -> None:
    from ..organizations.test_organizations import create_team, join

    ada = harness.user("ada@example.com")
    org = create_team(ada)["id"]
    bob = join(harness, ada, org, "bob@example.com", "member")
    bob.put("/v1/me/active-organization", json={"organization_id": org})
    project = bob.post("/v1/projects", json={"name": "Shared"}).json()
    ada.put("/v1/me/active-organization", json={"organization_id": org})
    assert ada.get(f"/v1/projects/{project['id']}").status_code == 200
    assert ada.post(f"/v1/projects/{project['id']}/archive").status_code == 200
