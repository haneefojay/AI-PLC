"""An account archive contains the same evidence as the stored report."""

import hashlib
import json
from io import BytesIO
from uuid import UUID
from zipfile import ZipFile

from .conftest import Runs


def test_export_and_purge_run_evidence(runs_harness: Runs) -> None:
    h = runs_harness.harness
    client = h.user("evidence@example.com")
    user = UUID(h.me(client)["user"]["id"])
    run = runs_harness.new_run(client)
    runs_harness.execute(run["id"])
    with ZipFile(BytesIO(client.get("/v1/me/export").content)) as z:
        assert json.loads(z.read("programs.json"))[0]["source"]
        assert json.loads(z.read("runs.json"))[0]["status"] == "passed"
        scenarios = json.loads(z.read("scenarios.json"))
        assert len(scenarios) == 2
        for scenario in scenarios:
            raw = z.read(f"traces/{run['id']}/{scenario['scenario_id']}.json")
            assert hashlib.sha256(raw).hexdigest() == scenario["trace_sha256"]
    assert client.delete("/v1/me").status_code == 204
    h.sql("UPDATE users SET deletion_due=now()-interval '1 second'")

    async def purge() -> None:
        state = h.app.state
        async with state.kernel.session_factory() as db:
            await state.modules.identity.data.purge(db, state.modules.identity, user)

    runs_harness.portal.call(purge)
    assert not h.sql("SELECT run_id FROM run_traces")
    assert not h.sql("SELECT id FROM runs")


def test_purge_preserves_shared_report_and_anonymous_spend(runs_harness: Runs) -> None:
    from ..organizations.test_organizations import create_team, join

    h = runs_harness.harness
    owner = h.user("team@example.com")
    team = create_team(owner)["id"]
    member = join(h, owner, team, "member@example.com", "member")
    user = UUID(h.me(member)["user"]["id"])
    h.sql(
        "INSERT INTO usage_ledger(id, month, organization_id, user_id, provider, model, "
        "reserved, cost, created_at) SELECT gen_random_uuid(),current_date, o.id, m.user_id, "
        "'scripted','test',123,123,now() FROM organizations o JOIN memberships m "
        "ON o.id=m.organization_id WHERE o.personal AND m.user_id=:uid",
        uid=user,
    )
    for client in (owner, member):
        assert (
            client.put("/v1/me/active-organization", json={"organization_id": team}).status_code
            == 200
        )
    run = runs_harness.new_run(member)
    runs_harness.execute(run["id"])
    assert member.delete("/v1/me").status_code == 204
    h.sql("UPDATE users SET deletion_due=now()-interval '1 second' WHERE id=:uid", uid=user)

    async def purge() -> None:
        state = h.app.state
        async with state.kernel.session_factory() as db:
            await state.modules.identity.data.purge(db, state.modules.identity, user)

    runs_harness.portal.call(purge)
    assert not h.sql("SELECT id FROM users WHERE id=:uid", uid=user)
    assert owner.get(f"/v1/runs/{run['id']}/report").json()["status"] == "passed"
    assert len(h.sql("SELECT run_id FROM run_traces")) == 2
    charge = h.sql("SELECT user_id,organization_id,cost FROM usage_ledger")[0]
    assert tuple(charge) == (UUID(int=0), UUID(int=0), 123)
