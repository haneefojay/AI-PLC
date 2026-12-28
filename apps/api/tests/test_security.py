"""Security properties of auth.v1, organizations.v1 and projects.v1 (docs/specs/auth.md).

Origin checks (CSRF), rate limits with backoff, anti-enumeration, and two route-table sweeps:
every protected route answers 401 without a session, and every organisation or project route
answers 404 for someone outside the organisation. The sweeps fail when a new route is added
without being classified here, so new endpoints cannot silently skip these checks.
"""

from __future__ import annotations

import json
import statistics
import time
import uuid
from pathlib import Path
from typing import Any

import pytest
import structlog
from structlog.testing import capture_logs

from aiplc_agent.engine import EXAMPLE
from aiplc_api import errors

from .conftest import PASSWORD, Harness

UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}

# Routes that answer without a session. Everything else must answer 401 without one.
PUBLIC = {
    ("GET", "/health"),
    ("GET", "/ready"),
    ("POST", "/v1/auth/register"),
    ("POST", "/v1/auth/email-verification"),
    ("POST", "/v1/auth/sign-in"),
    ("POST", "/v1/auth/sign-in/mfa"),
    ("POST", "/v1/auth/sign-out"),
    ("POST", "/v1/auth/password-reset"),
    ("POST", "/v1/auth/password-reset/confirm"),
    ("POST", "/v1/auth/mfa-reset/confirm"),
    ("POST", "/v1/auth/mfa-reset/cancel"),
    ("POST", "/v1/auth/deletion/cancel"),
    ("GET", "/v1/plants"),
    ("GET", "/v1/plants/{plant_id}"),
    ("GET", "/v1/plants/{plant_id}/reference-trace"),
}


def api_routes(harness: Harness) -> list[tuple[str, str]]:
    """Every operation, from the OpenAPI document (it lists each included route)."""
    paths: dict[str, dict[str, Any]] = harness.app.openapi()["paths"]
    return [
        (method.upper(), path)
        for path, operations in paths.items()
        for method in operations
        if method in {"get", "post", "put", "patch", "delete"}
    ]


def fill(path: str, **ids: str) -> str:
    for name, value in ids.items():
        path = path.replace("{" + name + "}", value)
    return path


# --- Origin check (CSRF) -------------------------------------------------------------------


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Origin": "https://evil.example"},
        {"Origin": "null"},
        {"Origin": "http://localhost:3000.evil.example"},
        {"Referer": "https://evil.example/page"},
        {"Origin": "http://localhost:3001"},
    ],
    ids=["none", "foreign", "null", "suffix-trick", "foreign-referer", "other-port"],
)
def test_state_changing_requests_from_untrusted_origins_are_refused(
    harness: Harness, headers: dict[str, str]
) -> None:
    client = harness.browser(origin=None)
    response = client.post(
        "/v1/auth/sign-in",
        json={"email": "ada@example.com", "password": PASSWORD},
        headers=headers,
    )
    assert response.status_code == 403
    error = response.json()["error"]
    assert error["code"] == "forbidden"
    assert error["request_id"] == response.headers["x-request-id"]
    assert harness.audit_types() == []  # refused before any handler ran


def test_every_unsafe_method_is_checked(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    stranger = {"Origin": "https://evil.example"}
    assert client.patch("/v1/me", json={"display_name": "X"}, headers=stranger).status_code == 403
    assert client.post("/v1/projects", json={"name": "X"}, headers=stranger).status_code == 403
    assert client.delete(f"/v1/auth/sessions/{uuid.uuid4()}", headers=stranger).status_code == 403
    assert (
        client.put(
            "/v1/me/active-organization",
            json={"organization_id": str(uuid.uuid4())},
            headers=stranger,
        ).status_code
        == 403
    )
    assert harness.me(client)["user"]["display_name"] == "Ada"


def test_a_trusted_referer_is_accepted_when_origin_is_absent(harness: Harness) -> None:
    client = harness.browser(origin=None)
    response = client.post(
        "/v1/auth/password-reset",
        json={"email": "ada@example.com"},
        headers={"Referer": "http://localhost:3000/forgot-password"},
    )
    assert response.status_code == 202


def test_safe_methods_need_no_origin(harness: Harness) -> None:
    assert harness.browser(origin=None).get("/health").status_code == 200


def test_denied_requests_are_logged_with_the_user(
    harness: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = harness.user("ada@example.com")
    user_id = harness.me(client)["user"]["id"]
    missing = "/v1/projects/00000000-0000-7000-8000-000000000000"
    with capture_logs(processors=[structlog.contextvars.merge_contextvars]) as logs:
        # Loggers are cached on first use; a fresh one is bound to the capturing configuration.
        monkeypatch.setattr(errors, "log", structlog.get_logger("test"))
        client.get(missing)
        harness.browser().get("/v1/me")
    denied = [entry for entry in logs if entry["event"] == "request.denied"]
    assert [(e["status"], e["path"], e.get("user_id")) for e in denied] == [
        (404, missing, user_id),
        (401, "/v1/me", None),
    ]


def test_no_response_may_be_cached(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    responses = [
        client.get("/v1/me"),
        client.post("/v1/auth/mfa/totp/setup"),
        client.get("/v1/projects/00000000-0000-7000-8000-000000000000"),
        harness.browser(origin=None).post("/v1/auth/sign-out"),
        harness.browser().get("/health"),
    ]
    assert [r.headers.get("cache-control") for r in responses] == ["no-store"] * len(responses)


def test_every_response_is_unsniffable_and_cannot_run_as_a_page(harness: Harness) -> None:
    responses = [
        harness.browser().get("/health"),
        harness.browser().get("/v1/me"),  # 401
        harness.browser().get("/v1/nowhere"),  # 404
        harness.browser().get("/openapi.json"),
    ]
    for response in responses:
        assert response.headers["x-content-type-options"] == "nosniff"
        csp = response.headers["content-security-policy"]
        assert csp == "default-src 'none'; frame-ancestors 'none'"


def test_the_development_docs_page_keeps_its_scripts(harness: Harness) -> None:
    response = harness.browser().get("/docs")
    assert response.headers["content-type"].startswith("text/html")
    assert "content-security-policy" not in response.headers
    assert response.headers["x-content-type-options"] == "nosniff"


# --- rate limits and backoff ----------------------------------------------------------------


def assert_rate_limited(response: Any) -> int:
    assert response.status_code == 429, response.text
    assert response.json()["error"]["code"] == "rate_limited"
    assert response.json()["error"]["retryable"] is True
    retry_after = int(response.headers["retry-after"])
    assert retry_after > 0
    return retry_after


def test_failed_sign_ins_back_off_progressively_and_never_lock_permanently(
    harness: Harness,
) -> None:
    client = harness.browser()
    harness.register(client, "ada@example.com")
    wrong = {"email": "ada@example.com", "password": "not the password"}
    for _ in range(5):  # free failures
        assert client.post("/v1/auth/sign-in", json=wrong).status_code == 401
    first_block = assert_rate_limited(client.post("/v1/auth/sign-in", json=wrong))
    assert first_block <= 30
    # Blocked even with the right password, without verifying it.
    right = {"email": "ada@example.com", "password": PASSWORD}
    assert_rate_limited(client.post("/v1/auth/sign-in", json=right))

    # When the block ends, the next failure doubles it (progressive), capped at 15 minutes.
    redis = harness.app.state.kernel.redis
    portal = harness.main.portal
    assert portal is not None
    blocks = [key for key in portal.call(redis.keys, "*block*")]
    assert len(blocks) == 1
    portal.call(redis.delete, *blocks)
    assert client.post("/v1/auth/sign-in", json=wrong).status_code == 401
    second_block = assert_rate_limited(client.post("/v1/auth/sign-in", json=wrong))
    assert 30 < second_block <= 60
    ttl = portal.call(redis.ttl, blocks[0])
    assert 0 < ttl <= 15 * 60

    # The block expires; a correct password then signs in and clears the failures.
    portal.call(redis.delete, *portal.call(redis.keys, "*block*"))
    assert client.post("/v1/auth/sign-in", json=right).status_code == 200
    assert portal.call(redis.keys, "*fail*") == []


def test_unknown_accounts_back_off_like_real_ones(harness: Harness) -> None:
    client = harness.browser()
    body = {"email": "nobody@example.com", "password": "not the password"}
    for _ in range(5):
        assert client.post("/v1/auth/sign-in", json=body).status_code == 401
    assert_rate_limited(client.post("/v1/auth/sign-in", json=body))


def test_registration_is_limited_per_address(harness: Harness) -> None:
    client = harness.browser()
    body = {"email": "ada@example.com", "password": PASSWORD, "display_name": "Ada"}
    for _ in range(3):
        assert client.post("/v1/auth/register", json=body).status_code == 202
    assert_rate_limited(client.post("/v1/auth/register", json=body))


def test_password_reset_is_limited_per_address(harness: Harness) -> None:
    client = harness.browser()
    for _ in range(3):
        response = client.post("/v1/auth/password-reset", json={"email": "ada@example.com"})
        assert response.status_code == 202
    assert_rate_limited(client.post("/v1/auth/password-reset", json={"email": "ada@example.com"}))


def test_token_guessing_is_limited_per_ip(harness: Harness) -> None:
    client = harness.browser()
    for _ in range(30):
        response = client.post("/v1/auth/email-verification", json={"token": "guess"})
        assert response.status_code == 400
    assert_rate_limited(client.post("/v1/auth/email-verification", json={"token": "guess"}))


def test_resending_verification_is_limited_per_user(harness: Harness) -> None:
    client = harness.user("ada@example.com", verified=False)
    for _ in range(3):
        assert client.post("/v1/auth/email-verification/resend").status_code == 202
    assert_rate_limited(client.post("/v1/auth/email-verification/resend"))


# --- anti-enumeration -------------------------------------------------------------------------


def test_registering_an_existing_address_looks_the_same_and_emails_the_owner(
    harness: Harness,
) -> None:
    client = harness.browser()
    body = {"email": "ada@example.com", "password": PASSWORD, "display_name": "Ada"}
    first = client.post("/v1/auth/register", json=body)
    second = client.post("/v1/auth/register", json={**body, "email": "ADA@example.com"})
    assert first.status_code == second.status_code == 202
    assert first.json() == second.json()
    assert len(harness.sql("SELECT id FROM users")) == 1
    subjects = [mail.subject for mail in harness.mails_to("ada@example.com")]
    assert len(subjects) == 2
    assert "someone tried to create" in subjects[1].lower()


def test_sign_in_takes_comparable_time_for_unknown_accounts(harness: Harness) -> None:
    client = harness.browser()
    harness.register(client, "ada@example.com")

    def timed(email: str) -> float:
        start = time.perf_counter()
        response = client.post(
            "/v1/auth/sign-in", json={"email": email, "password": "not the password"}
        )
        assert response.status_code == 401
        return time.perf_counter() - start

    timed("warm-up@example.com")
    known = [timed("ada@example.com") for _ in range(4)]  # 4 < 5 free failures
    unknown = [timed(f"nobody{i}@example.com") for i in range(4)]
    ratio = statistics.median(unknown) / statistics.median(known)
    # Both verify an Argon2id hash (a dummy one for unknown accounts): about 25 ms each.
    assert 0.5 < ratio < 2.0, (known, unknown)


# --- the 401 sweep ---------------------------------------------------------------------------


def test_every_protected_route_needs_a_session(harness: Harness) -> None:
    client = harness.browser()
    placeholder = str(uuid.uuid4())
    checked = 0
    for method, path in api_routes(harness):
        if (method, path) in PUBLIC:
            continue
        url = fill(
            path,
            organization_id=placeholder,
            user_id=placeholder,
            invitation_id=placeholder,
            project_id=placeholder,
            session_id=placeholder,
        )
        response = client.request(method, url, json={} if method in UNSAFE else None)
        assert response.status_code == 401, f"{method} {path} answered {response.status_code}"
        assert response.json()["error"]["code"] == "unauthorized"
        checked += 1
    assert checked >= 30


def test_public_routes_are_all_real_routes(harness: Harness) -> None:
    assert set(api_routes(harness)) >= PUBLIC


# --- the cross-tenant sweep ---------------------------------------------------------------------


def tenant_setup(harness: Harness) -> dict[str, Any]:
    """Ada owns a team with a pending invitation and a project; Bob is outside it."""
    ada = harness.user("ada@example.com", name="Ada")
    bob = harness.user("bob@example.com", name="Bob")
    team = ada.post("/v1/organizations", json={"name": "Ada's Team"}).json()
    invitation = ada.post(
        f"/v1/organizations/{team['id']}/invitations",
        json={"email": "carol@example.com", "role": "member"},
    ).json()
    ada.put("/v1/me/active-organization", json={"organization_id": team["id"]})
    project = ada.post("/v1/projects", json={"name": "Secret"}).json()
    ada_user_id = harness.me(ada)["user"]["id"]
    return {
        "ada": ada,
        "bob": bob,
        "organization_id": team["id"],
        "invitation_id": invitation["id"],
        "project_id": project["id"],
        "user_id": ada_user_id,
    }


# A valid body for every organisation and project route, so the 404 cannot be a 422 in disguise.
TENANT_BODIES: dict[tuple[str, str], dict[str, Any] | None] = {
    ("GET", "/v1/admin/organizations/{organization_id}"): None,
    ("POST", "/v1/admin/organizations/{organization_id}/suspend"): {"reason": "Incident"},
    ("POST", "/v1/admin/organizations/{organization_id}/reactivate"): {"reason": "Resolved"},
    ("PUT", "/v1/admin/organizations/{organization_id}/limits"): {
        "key": "runs.daily",
        "value": 0,
        "reason": "Incident",
    },
    ("GET", "/v1/organizations/{organization_id}"): None,
    ("PATCH", "/v1/organizations/{organization_id}"): {"name": "Taken over"},
    ("GET", "/v1/organizations/{organization_id}/members"): None,
    ("PATCH", "/v1/organizations/{organization_id}/members/{user_id}"): {"role": "member"},
    ("DELETE", "/v1/organizations/{organization_id}/members/{user_id}"): None,
    ("POST", "/v1/organizations/{organization_id}/invitations"): {
        "email": "mallory@example.com",
        "role": "member",
    },
    ("GET", "/v1/organizations/{organization_id}/invitations"): None,
    ("DELETE", "/v1/organizations/{organization_id}/invitations/{invitation_id}"): None,
    ("GET", "/v1/projects/{project_id}"): None,
    ("PATCH", "/v1/projects/{project_id}"): {"name": "Taken over"},
    ("POST", "/v1/projects/{project_id}/archive"): None,
    ("POST", "/v1/projects/{project_id}/restore"): None,
    ("POST", "/v1/projects/{project_id}/programs"): {"source": "PROGRAM Main\nEND_PROGRAM\n"},
    ("GET", "/v1/projects/{project_id}/programs"): None,
    ("GET", "/v1/projects/{project_id}/runs"): None,
    ("GET", "/v1/projects/{project_id}/plant"): None,
    ("POST", "/v1/projects/{project_id}/plant/propose"): {
        "revision": 0,
        "spec_version_id": str(uuid.uuid4()),
    },
    ("PATCH", "/v1/projects/{project_id}/plant"): {
        "revision": 1,
        "components": [{"type": "motor", "id": "DRIVE", "bind": {"command": "MOTOR"}}],
    },
    ("POST", "/v1/projects/{project_id}/plant/confirm"): {"revision": 1},
    ("GET", "/v1/projects/{project_id}/spec"): None,
    ("PATCH", "/v1/projects/{project_id}/spec"): {"revision": 0, "draft": EXAMPLE},
    ("GET", "/v1/projects/{project_id}/spec/versions/{version_id}/bench"): None,
    ("POST", "/v1/projects/{project_id}/spec/confirm"): {"revision": 0},
    ("POST", "/v1/projects/{project_id}/spec/messages"): {
        "revision": 0,
        "message": "Start a conveyor",
    },
    ("GET", "/v1/projects/{project_id}/program-draft"): None,
    ("PUT", "/v1/projects/{project_id}/program-draft"): {
        "source": "PROGRAM Main\nEND_PROGRAM\n",
        "revision": 0,
    },
    ("DELETE", "/v1/projects/{project_id}/program-draft"): None,
}
# Required query parameters, for the same reason.
TENANT_QUERIES: dict[tuple[str, str], str] = {
    ("DELETE", "/v1/projects/{project_id}/program-draft"): "?revision=1",
}


def test_every_tenant_route_is_classified(harness: Harness) -> None:
    tenant_routes = {
        (method, path)
        for method, path in api_routes(harness)
        if "{organization_id}" in path or "{project_id}" in path
    }
    assert tenant_routes == set(TENANT_BODIES)


def test_another_organisations_resources_answer_404_on_every_route(harness: Harness) -> None:
    ids = tenant_setup(harness)
    bob = ids["bob"]
    for (method, path), body in TENANT_BODIES.items():
        url = fill(
            path,
            organization_id=ids["organization_id"],
            user_id=ids["user_id"],
            invitation_id=ids["invitation_id"],
            project_id=ids["project_id"],
            version_id=str(uuid.uuid4()),
        ) + TENANT_QUERIES.get((method, path), "")
        response = bob.request(method, url, json=body)
        assert response.status_code == 404, f"{method} {path} answered {response.status_code}"
        assert response.json()["error"]["code"] == "not_found"

    # A ladder program is refused the same way as an ST program.
    example = Path(__file__).parents[3] / "schemas/examples/ladder/valid-batch-mixer.json"
    ladder: Any = json.loads(example.read_text())
    body = {"source_kind": "ladder", "ladder": ladder}
    response = bob.post(f"/v1/projects/{ids['project_id']}/programs", json=body)
    assert response.status_code == 404

    # Nothing changed.
    ada = ids["ada"]
    assert ada.get(f"/v1/organizations/{ids['organization_id']}").json()["name"] == "Ada's Team"
    project = ada.get(f"/v1/projects/{ids['project_id']}").json()
    assert project["name"] == "Secret" and project["archived_at"] is None
    assert (
        len(ada.get(f"/v1/organizations/{ids['organization_id']}/invitations").json()["items"]) == 1
    )


def test_bob_cannot_switch_into_an_organisation_he_does_not_belong_to(harness: Harness) -> None:
    ids = tenant_setup(harness)
    response = ids["bob"].put(
        "/v1/me/active-organization", json={"organization_id": ids["organization_id"]}
    )
    assert response.status_code == 404


def test_projects_of_a_users_other_organisation_are_not_reachable(harness: Harness) -> None:
    """Even your own organisation's project answers 404 while another one is active."""
    ids = tenant_setup(harness)
    ada = ids["ada"]
    personal = next(
        m["organization"]["id"]
        for m in harness.me(ada)["memberships"]
        if m["organization"]["personal"]
    )
    ada.put("/v1/me/active-organization", json={"organization_id": personal})
    assert ada.get(f"/v1/projects/{ids['project_id']}").status_code == 404
    assert ada.get("/v1/projects").json()["items"] == []


# --- verified email gates ---------------------------------------------------------------------


def test_unverified_users_cannot_create_organisations(harness: Harness) -> None:
    client = harness.user("ada@example.com", verified=False)
    response = client.post("/v1/organizations", json={"name": "Team"})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "email_not_verified"
