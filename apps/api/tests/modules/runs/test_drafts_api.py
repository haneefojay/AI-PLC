"""Program drafts (docs/specs/runs.md section 1a): one per user and project, private, written
with a revision check, never overwritten silently, removed when the membership ends."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Engine

from ..organizations.test_organizations import create_team, join, user_id
from .conftest import GOOD, Runs

EDITED = GOOD.replace("latch", "latch, edited")


def draft_path(project_id: str) -> str:
    return f"/v1/projects/{project_id}/program-draft"


def test_a_draft_starts_empty_then_saves_with_revisions(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    assert ada.get(draft_path(project_id)).json() == {"draft": None}

    v1 = runs_harness.program(ada, project_id)
    first = ada.put(
        draft_path(project_id), json={"source": EDITED, "base_program_id": v1["id"], "revision": 0}
    )
    assert first.status_code == 200, first.text
    draft = first.json()
    assert draft["revision"] == 1 and draft["source"] == EDITED
    assert draft["base_program_id"] == v1["id"]
    assert draft["size_bytes"] == len(EDITED.encode()) and len(draft["sha256"]) == 64

    second = ada.put(draft_path(project_id), json={"source": "", "revision": 1}).json()
    assert second["revision"] == 2 and second["source"] == "" and second["size_bytes"] == 0
    assert second["base_program_id"] is None
    assert ada.get(draft_path(project_id)).json()["draft"]["revision"] == 2

    # A draft is not a version: nothing was added to the project's versions.
    assert len(ada.get(f"/v1/projects/{project_id}/programs").json()["items"]) == 1


def test_a_stale_revision_is_refused_with_the_stored_copy(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    ada.put(draft_path(project_id), json={"source": GOOD, "revision": 0})
    ada.put(draft_path(project_id), json={"source": EDITED, "revision": 1})

    stale = ada.put(draft_path(project_id), json={"source": "mine", "revision": 1})
    assert stale.status_code == 409
    error = stale.json()["error"]
    assert error["code"] == "conflict"
    current = error["details"][0]["current"]
    assert current["revision"] == 2 and current["source"] == EDITED

    # A second "first" save (revision 0) is a conflict too, not an overwrite.
    assert ada.put(draft_path(project_id), json={"source": "x", "revision": 0}).status_code == 409

    gone = ada.delete(f"{draft_path(project_id)}?revision=1")
    assert gone.status_code == 409
    assert ada.delete(f"{draft_path(project_id)}?revision=2").status_code == 204
    assert ada.get(draft_path(project_id)).json() == {"draft": None}
    assert ada.delete(f"{draft_path(project_id)}?revision=2").status_code == 204

    after = ada.put(draft_path(project_id), json={"source": "x", "revision": 3})
    assert after.status_code == 409
    assert after.json()["error"]["details"] == [{"current": None}]


def test_two_concurrent_writes_from_one_revision_let_exactly_one_win(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    ada.put(draft_path(project_id), json={"source": GOOD, "revision": 0})

    def write(source: str) -> int:
        response = ada.put(draft_path(project_id), json={"source": source, "revision": 1})
        return response.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = sorted(pool.map(write, ["tab one", "tab two"]))
    assert codes == [200, 409]
    assert ada.get(draft_path(project_id)).json()["draft"]["revision"] == 2


def test_limits_and_validation(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    other = runs_harness.project(ada, "Other")
    foreign_version = runs_harness.program(ada, other)

    big = ada.put(draft_path(project_id), json={"source": "x" * (64 * 1024 + 1), "revision": 0})
    assert big.status_code == 413
    exact = ada.put(draft_path(project_id), json={"source": "x" * (64 * 1024), "revision": 0})
    assert exact.status_code == 200

    wrong_base = ada.put(
        draft_path(project_id),
        json={"source": GOOD, "base_program_id": foreign_version["id"], "revision": 1},
    )
    assert wrong_base.status_code == 422
    negative = ada.put(draft_path(project_id), json={"source": GOOD, "revision": -1})
    assert negative.status_code == 422
    extra = ada.put(draft_path(project_id), json={"source": GOOD, "revision": 1, "user_id": "x"})
    assert extra.status_code == 422
    assert ada.delete(draft_path(project_id)).status_code == 422


def test_archived_projects_keep_the_draft_read_only(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    ada.put(draft_path(project_id), json={"source": GOOD, "revision": 0})
    ada.post(f"/v1/projects/{project_id}/archive")
    assert ada.get(draft_path(project_id)).json()["draft"]["source"] == GOOD
    assert ada.put(draft_path(project_id), json={"source": "x", "revision": 1}).status_code == 409
    assert ada.delete(f"{draft_path(project_id)}?revision=1").status_code == 409


def test_drafts_are_private_to_their_user_and_organisation(runs_harness: Runs) -> None:
    harness = runs_harness.harness
    ada = harness.user("ada@example.com")
    team = create_team(ada)
    bob = join(harness, ada, team["id"], "bob@example.com", "member")
    for client in (ada, bob):
        assert (
            client.put(
                "/v1/me/active-organization", json={"organization_id": team["id"]}
            ).status_code
            == 200
        )
    project_id = runs_harness.project(ada)
    ada.put(draft_path(project_id), json={"source": "ada's draft", "revision": 0})

    # Bob shares the project but never sees Ada's draft; he has his own.
    assert bob.get(draft_path(project_id)).json() == {"draft": None}
    bob.put(draft_path(project_id), json={"source": "bob's draft", "revision": 0})
    assert ada.get(draft_path(project_id)).json()["draft"]["source"] == "ada's draft"
    assert bob.get(draft_path(project_id)).json()["draft"]["source"] == "bob's draft"

    # Another organisation (and Ada's personal one, while it is not active) gets 404.
    mallory = harness.user("mallory@example.com")
    for response in (
        mallory.get(draft_path(project_id)),
        mallory.put(draft_path(project_id), json={"source": "x", "revision": 0}),
        mallory.delete(draft_path(project_id), params={"revision": 1}),
    ):
        assert response.status_code == 404, (
            f"{response.request.method} answered {response.status_code}"
        )


def test_a_members_drafts_go_when_they_leave_or_are_removed(runs_harness: Runs, db: Engine) -> None:
    harness = runs_harness.harness
    ada = harness.user("ada@example.com")
    team = create_team(ada)
    bob = join(harness, ada, team["id"], "bob@example.com", "member")
    carol = join(harness, ada, team["id"], "carol@example.com", "member")
    for client in (ada, bob, carol):
        client.put("/v1/me/active-organization", json={"organization_id": team["id"]})
    project_id = runs_harness.project(ada)
    for client in (ada, bob, carol):
        client.put(draft_path(project_id), json={"source": "work", "revision": 0})

    def drafts_of(client: Any) -> int:
        with db.connect() as connection:
            count = connection.execute(
                text("SELECT count(*) FROM program_drafts WHERE user_id = :u"),
                {"u": user_id(harness, client)},
            ).scalar_one()
        return int(count)

    bob_id = user_id(harness, bob)
    assert ada.delete(f"/v1/organizations/{team['id']}/members/{bob_id}").status_code == 204
    carol_id = user_id(harness, carol)
    assert carol.delete(f"/v1/organizations/{team['id']}/members/{carol_id}").status_code == 204

    assert drafts_of(bob) == 0
    assert drafts_of(carol) == 0
    assert drafts_of(ada) == 1


def test_draft_writes_are_rate_limited(runs_harness: Runs) -> None:
    ada = runs_harness.harness.user("ada@example.com")
    project_id = runs_harness.project(ada)
    revision = 0
    for _ in range(120):
        response = ada.put(draft_path(project_id), json={"source": "x", "revision": revision})
        assert response.status_code == 200
        revision = response.json()["revision"]
    limited = ada.put(draft_path(project_id), json={"source": "x", "revision": revision})
    assert limited.status_code == 429
    assert int(limited.headers["Retry-After"]) >= 1
    # Reading is not limited.
    assert ada.get(draft_path(project_id)).status_code == 200
