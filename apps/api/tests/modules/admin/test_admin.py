"""Administration through the assembled API, using real sessions, Redis and mail."""

import re
import uuid
from typing import Any

from fastapi.testclient import TestClient

from aiplc_core.modules.identity import complete_mfa_reset

from ...conftest import PASSWORD, Harness
from ..identity.test_auth import enable_totp

BASE = "/v1/admin"
WHY = {"reason": "Support case 123"}


def operator(h: Harness, role: str = "administrator") -> TestClient:
    email = f"{role}@example.com"
    client = h.user(email)
    enable_totp(h, client)
    h.sql(
        "INSERT INTO platform_staff SELECT id,:role,now(),'operator' FROM users WHERE email=:email",
        role=role,
        email=email,
    )
    assert h.me(client)["platform_role"] == role
    return client


def operations(h: Harness) -> list[tuple[str, str]]:
    return [
        (verb, path.removeprefix(BASE))
        for path, verbs in h.app.openapi()["paths"].items()
        if path.startswith(BASE + "/")
        for verb in verbs
    ]


def test_console_deadlines(harness: Harness) -> None:
    from datetime import datetime, timedelta

    customer = harness.user("customer@example.com")
    enable_totp(harness, customer)
    staff = operator(harness)

    def deadlines(client: TestClient) -> tuple[str | None, str | None]:
        me = harness.me(client)
        return me["admin_read_expires_at"], me["admin_write_expires_at"]

    assert deadlines(customer) == (None, None)
    read, write = deadlines(staff)
    assert read and write
    assert datetime.fromisoformat(read) - datetime.fromisoformat(write) == timedelta(minutes=20)
    harness.sql("UPDATE sessions SET mfa_verified_at=now()-interval '11 minutes'")
    read, write = deadlines(staff)
    assert read and write is None
    harness.sql("UPDATE sessions SET mfa_verified_at=now(),mfa_method='recovery_code'")
    read, write = deadlines(staff)
    assert read and write is None
    harness.sql("UPDATE sessions SET mfa_verified_at=now()-interval '30 minutes'")
    assert deadlines(staff) == (None, None)


def test_route_sweep(harness: Harness) -> None:
    routes = operations(harness)
    assert len(routes) == 33
    customer = harness.user("customer@example.com")
    assert harness.me(customer)["platform_role"] is None
    staff = operator(harness)
    support = operator(harness, "support")
    harness.sql(
        "UPDATE sessions SET mfa_verified_at=now()-interval '31 minutes' "
        "WHERE user_id IN (SELECT user_id FROM platform_staff WHERE role='administrator')"
    )
    for method, path in routes:
        url = BASE + re.sub(r"\{.*?\}", str(uuid.uuid4()), path)
        for who, expected in [(harness.main, 401), (customer, 404), (staff, 403)]:
            response = who.request(method, url, json={})
            assert response.status_code == expected, (url, response.text)
        if method == "get" and "{" not in path:
            response = support.get(url)
            assert response.status_code == (
                403 if path in ("/registration", "/beta-invitations") else 200
            ), (url, response.text)
    harness.sql(
        "UPDATE sessions SET mfa_verified_at=now(),mfa_method='recovery_code' "
        "WHERE user_id IN (SELECT user_id FROM platform_staff)"
    )
    assert staff.get(BASE + "/overview").status_code == 200
    for method, path in routes:
        if method != "get":
            response = staff.request(method, BASE + path, json=WHY)
            assert response.json()["error"]["code"] == "totp_required"
    harness.settings.admin_allowed_networks = ["10.0.0.0/8"]
    assert support.get(BASE + "/staff").status_code == 403


def test_reads_and_write_matrix(harness: Harness) -> None:
    customer = harness.user("person@example.com", verified=False)
    me = harness.me(customer)
    user = "/users/" + me["user"]["id"]
    org = "/organizations/" + me["active_organization_id"]
    staff = operator(harness)
    support = operator(harness, "support")
    for path in [
        user,
        org,
        "/users?q=person",
        "/organizations?q=Ada",
        "/audit?event_type=auth.registered",
        "/usage",
        "/overview",
        "/deployments",
        "/registration",
        "/beta-invitations",
        "/staff",
        "/runs?mode=manual",
    ]:
        result = staff.get(BASE + path)
        assert result.status_code == 200, (path, result.text)
    assert harness.audit_types().count("admin.viewed") == 6
    assert (
        staff.post(
            BASE + "/users/" + harness.me(support)["user"]["id"] + "/suspend", json=WHY
        ).status_code
        == 403
    )
    assert staff.post(BASE + user + "/suspend", json={"reason": " "}).status_code == 422
    assert (
        staff.put(
            BASE + "/switches/ai", json={**WHY, "paused": True, "confirmation": "oops"}
        ).status_code
        == 422
    )

    def change(method: str, path: str, allow: bool = False, **fields: Any) -> None:
        payload = {**WHY, **fields}
        if not allow:
            result = support.request(method, BASE + path, json=payload)
            assert result.status_code == 403, (path, result.text)
        before = len(harness.audit_types())
        response = (support if allow else staff).request(method, BASE + path, json=payload)
        assert response.status_code == 204, (path, response.text)
        events = harness.audit_types()[before:]
        assert len(events) == 1 and events[0].startswith("admin.")
        assert (
            harness.sql("SELECT metadata->>'reason' FROM audit_events ORDER BY id DESC LIMIT 1")[0][
                0
            ]
            == WHY["reason"]
        )

    change("post", user + "/verification-email", True)
    change("post", user + "/password-reset-email", True)
    change("post", user + "/sessions/revoke", True)
    assert "Sessions ended" in harness.last_mail("person@example.com").subject
    assert customer.get("/v1/me").status_code == 401
    harness.sign_in(customer, "person@example.com")
    change("post", user + "/suspend")
    assert "Account suspended" in harness.last_mail("person@example.com").subject
    assert customer.get("/v1/me").status_code == 401
    response = customer.post(
        "/v1/auth/sign-in", json={"email": "person@example.com", "password": PASSWORD}
    )
    assert response.json()["error"]["code"] == "account_suspended"
    count = len(harness.mail.sent)
    customer.post("/v1/auth/password-reset", json={"email": "person@example.com"})
    assert len(harness.mail.sent) == count
    change("post", user + "/reactivate")
    assert "Account reactivated" in harness.last_mail("person@example.com").subject
    harness.sign_in(customer, "person@example.com")
    change("post", org + "/suspend")
    change("post", org + "/reactivate")
    for subject in [user, org]:
        for value in (3, None):
            change("put", subject + "/limits", key="runs.daily", value=value)
    change("put", "/usage/budget", monthly_usd=13.54)
    for switch in ("ai", "runs"):
        change("put", "/switches/" + switch, paused=True, confirmation="pause " + switch)
        assert staff.get(BASE + "/switches").json()[switch + "_paused"]
        change("put", "/switches/" + switch, paused=False, confirmation="resume " + switch)
    assert staff.get(BASE + "/usage").json()["budget"]["monthly_usd"] == 13.54
    change("put", "/registration", mode="closed")
    change("post", "/beta-invitations", email="tester@example.com")
    invitation = staff.get(BASE + "/beta-invitations").json()["items"][0]
    change("delete", "/beta-invitations/" + invitation["id"])
    change("post", "/sessions/revoke-all", confirmation="revoke all sessions")
    assert staff.get("/v1/me").status_code == 200
    assert all(c.get("/v1/me").status_code == 401 for c in (support, customer))


def test_invitation_bound_to_address(harness: Harness) -> None:
    staff = operator(harness)
    endpoint = BASE + "/registration"
    body = {"display_name": "Bola", "password": PASSWORD, "email": "invited@example.com"}
    register = "/v1/auth/register"
    staff.put(endpoint, json={**WHY, "mode": "closed"})
    assert (
        harness.main.post(register, json={**body, "email": "closed@example.com"}).status_code == 403
    )
    staff.put(endpoint, json={**WHY, "mode": "invitation"})
    assert harness.main.post(register, json=body).status_code == 400
    staff.post(BASE + "/beta-invitations", json={**WHY, "email": body["email"]})
    body["beta_token"] = harness.token_from_last_mail(body["email"])
    assert (
        harness.main.post(register, json={**body, "email": "other@example.com"}).status_code == 400
    )
    assert harness.main.post(register, json=body).status_code == 202
    assert harness.main.post(register, json=body).status_code == 400
    harness.verify(harness.main, body["email"])


def test_recovery_cancel_and_complete(harness: Harness) -> None:
    staff = operator(harness)
    support = operator(harness, "support")
    email = "lost@example.com"
    user = harness.user(email)
    enable_totp(harness, user)
    path = BASE + "/users/" + harness.me(user)["user"]["id"] + "/mfa-reset"
    for method, event in [("POST", "started"), ("DELETE", "cancelled")]:
        assert support.request(method, path, json=WHY).status_code == 403
        before = len(harness.audit_types())
        assert staff.request(method, path, json=WHY).status_code == 204
        assert harness.audit_types()[before:] == ["admin.user.mfa_reset_" + event]
        assert (
            harness.sql("SELECT metadata->>'reason' FROM audit_events ORDER BY id DESC LIMIT 1")[0][
                0
            ]
            == WHY["reason"]
        )
    for cancel in [True, False]:
        assert staff.post(path, json=WHY).status_code == 204
        body = {"token": harness.token_from_last_mail(email), "password": PASSWORD}
        confirm = "/v1/auth/mfa-reset/confirm"
        assert harness.main.post(confirm, json={**body, "password": "wrong"}).status_code == 401
        assert harness.main.post(confirm, json=body).status_code == 204
        assert harness.main.post(confirm, json=body).status_code == 400
        assert harness.sql("SELECT complete_at>now()+interval '23 hours' FROM mfa_reset_requests")[
            0
        ][0]
        if cancel:
            key = harness.token_from_last_mail(email)
            assert (
                harness.main.post("/v1/auth/mfa-reset/cancel", json={"token": key}).status_code
                == 204
            )
    harness.sql("UPDATE mfa_reset_requests SET complete_at=now()-interval '1 second'")
    state = harness.app.state
    assert harness.main.portal
    harness.main.portal.call(complete_mfa_reset, state.kernel, state.modules.identity)
    assert "Two-step recovery complete" in harness.last_mail(email).subject
    assert user.get("/v1/me").status_code == 401
    harness.sign_in(user, email)
    assert not harness.me(user)["user"]["mfa_enabled"]


def test_cli_reuses_account_policy_and_audits_os_identity(harness: Harness) -> None:
    import pytest

    from aiplc_core.kernel.errors import ConflictError
    from aiplc_core.kernel.http.request import RequestMeta
    from aiplc_core.kernel.uow import UnitOfWork
    from aiplc_core.modules.admin.cli import execute, parser
    from aiplc_core.modules.admin.staff import Access
    from aiplc_core.modules.audit import StaffActor

    email = "duty@example.com"
    client = harness.user(email, verified=False)
    state = harness.app.state

    async def run(*args: str) -> None:
        async with state.kernel.session_factory() as db:
            ctx = Access(
                UnitOfWork(db, state.kernel.jobs),
                state.kernel,
                state.modules.identity,
                StaffActor(None, "administrator", RequestMeta(), "incident", "operator"),
            )
            await execute(ctx, parser().parse_args([*args, "--reason", "incident"]))
            await ctx.uow.commit()

    portal = harness.main.portal
    assert portal
    for _ in range(2):
        with pytest.raises(ConflictError):
            portal.call(run, "grant-role", email, "administrator")
        if not harness.me(client)["user"]["email_verified"]:
            harness.verify(client, email)
    enable_totp(harness, client)
    portal.call(run, "grant-role", email, "administrator")
    assert "Platform staff changed" in harness.last_mail(email).subject
    assert harness.me(client)["platform_role"] == "administrator"
    portal.call(run, "revoke-role", email)
    assert harness.me(client)["platform_role"] is None
    portal.call(run, "suspend-user", email)
    portal.call(run, "reactivate-user", email)
    portal.call(run, "revoke-sessions", email)
    portal.call(run, "revoke-sessions", "--all", "--confirm", "revoke all sessions")
    portal.call(run, "pause", "ai", "--confirm", "pause ai")
    portal.call(run, "resume", "runs", "--confirm", "resume runs")
    rows = harness.sql("SELECT metadata FROM audit_events WHERE event_type LIKE 'admin.%'")
    assert len(rows) == 8
    assert all(row[0]["os_user"] == "operator" and row[0]["reason"] == "incident" for row in rows)


def test_metadata_schemas_and_example(harness: Harness) -> None:
    import json
    from pathlib import Path

    from aiplc_core.modules.admin.api import Switch

    document = harness.app.openapi()
    checked: set[str] = set()
    forbidden = {
        "source",
        "spec",
        "prompt",
        "messages",
        "trace",
        "traces",
        "log",
        "agent_log",
        "password_hash",
        "token",
        "token_hash",
        "secret",
        "program",
        "metadata",
        "details",
        "profile",
        "provenance",
        "draft",
        "plan",
        "answer",
        "text",
        "entry",
        "compile_result",
        "error_message",
    }

    def check(schema: dict[str, Any]) -> None:
        if "$ref" in schema:
            name = str(schema["$ref"]).split("/")[-1]
            if name not in checked:
                checked.add(name)
                check(document["components"]["schemas"][name])
        for name, field in schema.get("properties", {}).items():
            assert name not in forbidden
            check(field)
        if "items" in schema:
            check(schema["items"])
        for key in ("anyOf", "oneOf", "allOf"):
            for child in schema.get(key, []):
                check(child)

    for method, path in operations(harness):
        if method == "get":
            check(
                document["paths"][BASE + path]["get"]["responses"]["200"]["content"][
                    "application/json"
                ]["schema"]
            )
    assert {"RunDetail", "UserDetail", "AuditItem", "OrgDetail"} <= checked
    spec = (Path(__file__).resolve().parents[5] / "docs/specs/admin.md").read_text()
    example = json.loads(spec.split("```json")[1].split("```")[0])
    Switch.model_validate(example).verify("pause ai")


def test_rate_limit_and_step_up(harness: Harness) -> None:
    staff = operator(harness)
    harness.sql("UPDATE sessions SET mfa_verified_at=now()-interval '11 minutes'")
    assert staff.get(BASE + "/staff").status_code == 200
    assert (
        staff.put(BASE + "/registration", json={**WHY, "mode": "open"}).json()["error"]["code"]
        == "totp_required"
    )
    for _ in range(118):
        assert staff.get(BASE + "/staff").status_code == 200
    limited = staff.get(BASE + "/staff")
    assert limited.status_code == 429 and "retry-after" in limited.headers


def test_disable_invalidates_outstanding_recovery_and_staff_access(harness: Harness) -> None:
    staff = operator(harness)
    user = harness.user("change@example.com")
    enable_totp(harness, user)
    path = BASE + "/users/" + harness.me(user)["user"]["id"] + "/mfa-reset"
    assert staff.post(path, json=WHY).status_code == 204
    token = harness.token_from_last_mail("change@example.com")
    assert user.delete("/v1/auth/mfa/totp").status_code == 204
    assert not harness.sql("SELECT user_id FROM mfa_reset_requests")
    result = user.post("/v1/auth/mfa-reset/confirm", json={"token": token, "password": PASSWORD})
    assert result.status_code == 400
    assert staff.delete("/v1/auth/mfa/totp").status_code == 204
    assert staff.get(BASE + "/overview").json()["error"]["code"] == "mfa_setup_required"


def test_staff_permissions_are_checked_by_the_actor() -> None:
    import pytest

    from aiplc_core.kernel.errors import ForbiddenError, ValidationFailedError
    from aiplc_core.kernel.http.request import RequestMeta
    from aiplc_core.modules.audit import StaffActor, StaffEvent

    support = {StaffEvent.VIEW, StaffEvent.VERIFY, StaffEvent.PASSWORD, StaffEvent.LOGOUT}
    server = {StaffEvent.GRANT, StaffEvent.REVOKE}
    for role in ("customer", "support", "administrator"):
        for action in StaffEvent:
            actor = StaffActor(uuid.uuid4(), role, RequestMeta(), "incident")
            if (
                role == "customer"
                or (role == "support" and action not in support)
                or action in server
            ):
                with pytest.raises(ForbiddenError):
                    actor.check(action)
            else:
                actor.check(action)
                if action != StaffEvent.VIEW:
                    with pytest.raises(ValidationFailedError):
                        StaffActor(actor.user_id, role, actor.meta).check(action)


def test_suspension_blocks_outgoing_and_pending_team_invitations(harness: Harness) -> None:
    from ..organizations.test_organizations import create_team, invite

    owner = harness.user("owner@example.com")
    member = harness.user("member@example.com")
    org = create_team(owner)["id"]
    invite(owner, org, "member@example.com")
    token = harness.token_from_last_mail("member@example.com")
    staff = operator(harness)
    path = "/organizations/" + org
    assert staff.post(BASE + path + "/suspend", json=WHY).status_code == 204
    assert owner.get("/v1" + path).status_code == 200
    send = owner.post(
        "/v1" + path + "/invitations", json={"email": "next@example.com", "role": "member"}
    )
    accept = member.post("/v1/invitations/accept", json={"token": token})
    for response in [send, accept]:
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "organization_suspended"
    assert staff.post(BASE + path + "/reactivate", json=WHY).status_code == 204
    assert member.post("/v1/invitations/accept", json={"token": token}).status_code == 200


def test_staff_deletion(harness: Harness) -> None:
    customer = harness.user("delete@example.com")
    staff = operator(harness)
    support = operator(harness, "support")
    url = BASE + "/users/" + harness.me(customer)["user"]["id"] + "/deletion"
    assert support.post(url, json=WHY).status_code == 403
    assert staff.post(url, json={"reason": " "}).status_code == 422
    assert staff.post(url, json=WHY).status_code == 204
    assert staff.post(url, json=WHY).status_code == 409
    assert customer.get("/v1/me").status_code == 401
    assert harness.audit_types().count("admin.user.deletion_requested") == 1
    assert staff.get(url.removesuffix("/deletion")).json()["deletion_pending"] is True
    assert staff.delete("/v1/me").status_code == 409
