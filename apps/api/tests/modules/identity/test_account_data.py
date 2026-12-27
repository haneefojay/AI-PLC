"""Account privacy through the production routers and a disposable database."""

import json
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from uuid import UUID
from zipfile import ZipFile

from ...conftest import PASSWORD, Harness

EMAIL = "ada@example.com"
CANCEL = "/v1/auth/deletion/cancel"


def test_policy_and_export(harness: Harness) -> None:
    client = harness.user(EMAIL)
    versions = harness.me(client)["policy"]
    assert versions.pop("accepted_at") is None
    for _ in range(2):
        assert client.post("/v1/me/terms", json=versions).status_code == 204
    assert harness.me(client)["policy"]["accepted_at"]
    assert harness.audit_types().count("auth.terms.accepted") == 1
    assert (
        client.post("/v1/me/terms", json={**versions, "privacy_version": "old"}).status_code == 409
    )
    assert client.post("/v1/projects", json={"name": "Personal"}).status_code == 201
    shared = client.post("/v1/organizations", json={"name": "Team"})
    assert shared.status_code == 201
    assert (
        client.put(
            "/v1/me/active-organization", json={"organization_id": shared.json()["id"]}
        ).status_code
        == 200
    )
    assert client.post("/v1/projects", json={"name": "Excluded"}).status_code == 201
    assert client.delete("/v1/me").status_code == 409
    result = client.get("/v1/me/export")
    assert result.status_code == 200 and "no-store" in result.headers["cache-control"]
    with ZipFile(BytesIO(result.content)) as z:
        assert len(json.loads(z.read("memberships.json"))) == 2
        assert [p["name"] for p in json.loads(z.read("projects.json"))] == ["Personal"]
        assert len(json.loads(z.read("acceptances.json"))) == 1
        for name in z.namelist():
            assert b"password_hash" not in z.read(name) and b"Excluded" not in z.read(name)
    harness.sql("UPDATE sessions SET recent_auth_at=NULL")
    assert client.get("/v1/me/export").status_code == 403
    assert client.delete("/v1/me").status_code == 403


def test_delete_and_cancel(harness: Harness) -> None:
    client = harness.user(EMAIL)
    other = harness.browser()
    harness.sign_in(other, EMAIL)
    with ThreadPoolExecutor(2) as pool:
        codes = list(pool.map(lambda c: c.delete("/v1/me").status_code, [client, other]))
    assert sorted(codes) in ([204, 401], [204, 409])
    assert harness.audit_types().count("auth.deletion.requested") == 1
    for c in (client, other):
        assert c.get("/v1/me").status_code == 401
    assert (
        client.post("/v1/auth/sign-in", json={"email": EMAIL, "password": PASSWORD}).status_code
        == 403
    )
    assert "/deletion/cancel#token=" in harness.last_mail(EMAIL).text
    body = {"token": harness.token_from_last_mail(EMAIL)}
    assert client.post(CANCEL, json=body).status_code == 204
    assert client.post(CANCEL, json=body).status_code == 400
    assert client.get("/v1/me").status_code == 401
    harness.sign_in(client, EMAIL)


def test_expiry_and_purge(harness: Harness) -> None:
    client = harness.user(EMAIL)
    uid = UUID(harness.me(client)["user"]["id"])
    assert client.post("/v1/projects", json={"name": "Delete me"}).status_code == 201
    assert client.delete("/v1/me").status_code == 204

    async def purge() -> None:
        state = harness.app.state
        async with state.kernel.session_factory() as db:
            await state.modules.identity.data.purge(db, state.modules.identity, uid)

    portal = harness.main.portal
    assert portal
    portal.call(purge)
    assert harness.sql("SELECT id FROM users")
    harness.sql("UPDATE users SET deletion_due=now()-interval '1 minute'")
    assert (
        client.post(CANCEL, json={"token": harness.token_from_last_mail(EMAIL)}).status_code == 400
    )
    portal.call(purge)
    portal.call(purge)
    assert not harness.sql("SELECT id FROM users")
    assert not harness.sql("SELECT id FROM projects")
    assert not harness.sql("SELECT id FROM organizations")
    assert harness.audit_types().count("auth.deleted") == 1
