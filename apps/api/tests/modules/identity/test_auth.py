"""auth.v1 flows (docs/specs/auth.md) against the real database, Redis and email job."""

from __future__ import annotations

import time
from http.cookies import SimpleCookie

from fastapi.testclient import TestClient
from httpx2 import Response
from pyotp.totp import TOTP

from ...conftest import PASSWORD, Harness

NEW_PASSWORD = "another long passphrase here"


def set_cookies(response: Response) -> SimpleCookie:
    cookie: SimpleCookie = SimpleCookie()
    for header in response.headers.get_list("set-cookie"):
        cookie.load(header)
    return cookie


# --- registration and verification ------------------------------------------------------


def test_register_creates_user_personal_org_and_sends_verification(harness: Harness) -> None:
    client = harness.browser()
    harness.register(client, "ada@example.com", name="Ada Lovelace")

    mail = harness.last_mail("ada@example.com")
    assert "Confirm your email" in mail.subject
    assert "#token=" in mail.text and "#token=" in mail.html
    (org,) = harness.sql("SELECT name, personal FROM organizations")
    assert tuple(org) == ("Ada Lovelace", True)
    (membership,) = harness.sql("SELECT role FROM memberships")
    assert membership[0] == "owner"
    assert sorted(harness.audit_types()) == ["auth.registered", "org.created"]


def test_register_stores_only_an_argon2id_hash(harness: Harness) -> None:
    harness.register(harness.browser(), "ada@example.com")
    (row,) = harness.sql("SELECT password_hash FROM users")
    assert row[0].startswith("$argon2id$v=19$m=19456,t=2,p=1$")
    assert PASSWORD not in row[0]


def test_register_rejects_short_and_common_passwords(harness: Harness) -> None:
    client = harness.browser()
    for password, problem in [
        ("short", "password_too_short"),
        ("password123", "password_too_common"),
    ]:
        response = client.post(
            "/v1/auth/register",
            json={"email": "ada@example.com", "password": password, "display_name": "Ada"},
        )
        assert response.status_code == 422
        body = response.json()["error"]
        assert body["code"] == "validation_error"
        assert body["details"][0]["type"] == problem
        assert body["details"][0]["location"] == ["body", "password"]
    assert harness.sql("SELECT id FROM users") == []


def test_long_passphrases_without_composition_rules_are_accepted(harness: Harness) -> None:
    client = harness.browser()
    harness.register(client, "ada@example.com", password="all lower case words " * 3)
    assert len(harness.sql("SELECT id FROM users")) == 1


def test_verification_link_works_once(harness: Harness) -> None:
    client = harness.browser()
    harness.register(client, "ada@example.com")
    token = harness.token_from_last_mail("ada@example.com")

    assert client.post("/v1/auth/email-verification", json={"token": token}).status_code == 204
    again = client.post("/v1/auth/email-verification", json={"token": token})
    assert again.status_code == 400
    assert again.json()["error"]["code"] == "invalid_token"
    (row,) = harness.sql("SELECT email_verified_at IS NOT NULL FROM users")
    assert row[0] is True
    assert "auth.email.verified" in harness.audit_types()


def test_expired_verification_link_is_refused(harness: Harness) -> None:
    client = harness.browser()
    harness.register(client, "ada@example.com")
    token = harness.token_from_last_mail("ada@example.com")
    harness.sql("UPDATE auth_tokens SET expires_at = now() - interval '1 second'")

    response = client.post("/v1/auth/email-verification", json={"token": token})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_token"


def test_resend_verification_sends_a_new_link_and_invalidates_the_old(harness: Harness) -> None:
    client = harness.user("ada@example.com", verified=False)
    old = harness.token_from_last_mail("ada@example.com")

    assert client.post("/v1/auth/email-verification/resend").status_code == 202
    new = harness.token_from_last_mail("ada@example.com")
    assert new != old
    assert client.post("/v1/auth/email-verification", json={"token": old}).status_code == 400
    assert client.post("/v1/auth/email-verification", json={"token": new}).status_code == 204


# --- sign-in, the cookie and sign-out ----------------------------------------------------


def test_sign_in_sets_a_hardened_session_cookie(harness: Harness) -> None:
    client = harness.browser()
    harness.register(client, "ada@example.com")
    response = client.post(
        "/v1/auth/sign-in", json={"email": "ADA@Example.com", "password": PASSWORD}
    )
    assert response.status_code == 200
    morsel = set_cookies(response)["zl_session"]
    assert morsel["httponly"] is True
    assert morsel["secure"] is True
    assert str(morsel["samesite"]).lower() == "lax"
    assert morsel["path"] == "/"
    assert not morsel["domain"]
    assert abs(int(morsel["max-age"]) - harness.settings.session_absolute_lifetime_seconds) <= 2
    # Only a hash of the token is stored.
    (row,) = harness.sql("SELECT token_hash FROM sessions")
    assert morsel.value.encode() not in bytes(row[0])
    assert len(bytes(row[0])) == 32


def test_sign_in_rotates_any_session_the_browser_already_had(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    before = client.cookies["zl_session"]
    harness.sign_in(client, "ada@example.com")
    assert client.cookies["zl_session"] != before
    stale = harness.browser()
    stale.cookies.set("zl_session", before)
    assert stale.get("/v1/me").status_code == 401
    (count,) = harness.sql("SELECT count(*) FROM sessions WHERE revoked_at IS NULL")
    assert count[0] == 1


def test_wrong_password_and_unknown_account_answer_identically(harness: Harness) -> None:
    client = harness.browser()
    harness.register(client, "ada@example.com")
    wrong = client.post("/v1/auth/sign-in", json={"email": "ada@example.com", "password": "x" * 9})
    unknown = client.post(
        "/v1/auth/sign-in", json={"email": "nobody@example.com", "password": "x" * 9}
    )
    assert wrong.status_code == unknown.status_code == 401
    for response in (wrong, unknown):
        error = response.json()["error"]
        error.pop("request_id")
        assert error == {
            "code": "invalid_credentials",
            "message": "Email or password is incorrect.",
            "retryable": False,
            "details": None,
        }
    assert harness.audit_types().count("auth.sign_in.failed") == 2


def test_sign_out_ends_the_session(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    token = client.cookies["zl_session"]
    response = client.post("/v1/auth/sign-out")
    assert response.status_code == 204
    assert set_cookies(response)["zl_session"]["max-age"] == "0"
    replay = harness.browser()
    replay.cookies.set("zl_session", token)
    assert replay.get("/v1/me").status_code == 401
    assert "auth.signed_out" in harness.audit_types()


def test_unauthenticated_requests_get_401(harness: Harness) -> None:
    response = harness.browser().get("/v1/me")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"


def test_idle_timeout_ends_the_session(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    harness.sql("UPDATE sessions SET idle_expires_at = now() - interval '1 second'")
    assert client.get("/v1/me").status_code == 401


def test_absolute_lifetime_ends_the_session_even_when_active(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    harness.sql("UPDATE sessions SET absolute_expires_at = now() - interval '1 second'")
    assert client.get("/v1/me").status_code == 401


def test_activity_extends_the_idle_expiry_but_never_past_the_absolute(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    harness.sql(
        "UPDATE sessions SET last_seen_at = now() - interval '1 hour', "
        "idle_expires_at = now() + interval '1 minute', "
        "absolute_expires_at = now() + interval '10 minutes'"
    )
    assert client.get("/v1/me").status_code == 200
    (row,) = harness.sql("SELECT idle_expires_at <= absolute_expires_at FROM sessions")
    assert row[0] is True
    (row,) = harness.sql("SELECT idle_expires_at > now() + interval '5 minutes' FROM sessions")
    assert row[0] is True


# --- password reset and change -----------------------------------------------------------


def test_password_reset_revokes_every_session(harness: Harness) -> None:
    first = harness.user("ada@example.com")
    second = harness.browser()
    harness.sign_in(second, "ada@example.com")

    anonymous = harness.browser()
    response = anonymous.post("/v1/auth/password-reset", json={"email": "ada@example.com"})
    assert response.status_code == 202
    token = harness.token_from_last_mail("ada@example.com")
    confirm = anonymous.post(
        "/v1/auth/password-reset/confirm", json={"token": token, "new_password": NEW_PASSWORD}
    )
    assert confirm.status_code == 204

    assert first.get("/v1/me").status_code == 401
    assert second.get("/v1/me").status_code == 401
    harness.sign_in(anonymous, "ada@example.com", password=NEW_PASSWORD)
    assert "changed" in harness.last_mail("ada@example.com").subject.lower()
    types = harness.audit_types()
    assert "auth.password.reset_requested" in types
    assert "auth.password.reset_completed" in types


def test_reset_link_is_single_use_and_expires(harness: Harness) -> None:
    harness.register(harness.browser(), "ada@example.com")
    client = harness.browser()
    client.post("/v1/auth/password-reset", json={"email": "ada@example.com"})
    token = harness.token_from_last_mail("ada@example.com")
    body = {"token": token, "new_password": NEW_PASSWORD}
    assert client.post("/v1/auth/password-reset/confirm", json=body).status_code == 204
    reused = client.post("/v1/auth/password-reset/confirm", json=body)
    assert reused.status_code == 400
    assert reused.json()["error"]["code"] == "invalid_token"

    client.post("/v1/auth/password-reset", json={"email": "ada@example.com"})
    token = harness.token_from_last_mail("ada@example.com")
    harness.sql(
        "UPDATE auth_tokens SET expires_at = now() - interval '1 second' WHERE used_at IS NULL"
    )
    expired = client.post(
        "/v1/auth/password-reset/confirm", json={"token": token, "new_password": PASSWORD}
    )
    assert expired.status_code == 400


def test_reset_for_an_unknown_address_answers_the_same_and_sends_nothing(
    harness: Harness,
) -> None:
    harness.register(harness.browser(), "ada@example.com")
    client = harness.browser()
    known = client.post("/v1/auth/password-reset", json={"email": "ada@example.com"})
    unknown = client.post("/v1/auth/password-reset", json={"email": "nobody@example.com"})
    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json() == {"status": "accepted"}
    assert harness.mails_to("nobody@example.com") == []


def test_reset_rejects_a_password_that_breaks_the_rules(harness: Harness) -> None:
    harness.register(harness.browser(), "ada@example.com")
    client = harness.browser()
    client.post("/v1/auth/password-reset", json={"email": "ada@example.com"})
    token = harness.token_from_last_mail("ada@example.com")
    response = client.post(
        "/v1/auth/password-reset/confirm", json={"token": token, "new_password": "short"}
    )
    assert response.status_code == 422
    # The link still works for a valid password.
    ok = client.post(
        "/v1/auth/password-reset/confirm", json={"token": token, "new_password": NEW_PASSWORD}
    )
    assert ok.status_code == 204


def test_change_password_keeps_this_session_and_revokes_the_others(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    other = harness.browser()
    harness.sign_in(other, "ada@example.com")
    before = client.cookies["zl_session"]

    wrong = client.post(
        "/v1/auth/password",
        json={"current_password": "not the password", "new_password": NEW_PASSWORD},
    )
    assert wrong.status_code == 401
    response = client.post(
        "/v1/auth/password", json={"current_password": PASSWORD, "new_password": NEW_PASSWORD}
    )
    assert response.status_code == 204
    assert client.cookies["zl_session"] != before  # rotated
    assert client.get("/v1/me").status_code == 200
    assert other.get("/v1/me").status_code == 401
    assert "auth.password.changed" in harness.audit_types()


def test_sign_in_upgrades_a_hash_with_old_parameters(harness: Harness) -> None:
    from aiplc_core.modules.identity import PasswordHasher

    harness.register(harness.browser(), "ada@example.com")
    weak = PasswordHasher(memory_kib=8192, time_cost=1).hash(PASSWORD)
    harness.sql("UPDATE users SET password_hash = :h", h=weak)
    harness.sign_in(harness.browser(), "ada@example.com")
    (row,) = harness.sql("SELECT password_hash FROM users")
    assert row[0].startswith("$argon2id$v=19$m=19456,t=2,p=1$")


# --- sessions ----------------------------------------------------------------------------


def test_list_and_revoke_sessions(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    other = harness.browser()
    harness.sign_in(other, "ada@example.com")

    items = client.get("/v1/auth/sessions").json()["items"]
    assert len(items) == 2
    assert sum(item["current"] for item in items) == 1
    other_id = next(item["id"] for item in items if not item["current"])

    assert client.delete(f"/v1/auth/sessions/{other_id}").status_code == 204
    assert other.get("/v1/me").status_code == 401
    assert client.get("/v1/me").status_code == 200
    assert "auth.session.revoked" in harness.audit_types()


def test_revoking_the_current_session_clears_the_cookie(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    (current,) = client.get("/v1/auth/sessions").json()["items"]
    response = client.delete(f"/v1/auth/sessions/{current['id']}")
    assert response.status_code == 204
    assert client.get("/v1/me").status_code == 401


def test_revoke_other_sessions(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    others = [harness.browser() for _ in range(2)]
    for other in others:
        harness.sign_in(other, "ada@example.com")
    assert client.post("/v1/auth/sessions/revoke-others").status_code == 204
    assert all(other.get("/v1/me").status_code == 401 for other in others)
    assert client.get("/v1/me").status_code == 200


def test_ending_other_sessions_needs_recent_authentication(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    other = harness.browser()
    harness.sign_in(other, "ada@example.com")
    items = client.get("/v1/auth/sessions").json()["items"]
    other_id = next(item["id"] for item in items if not item["current"])
    current_id = next(item["id"] for item in items if item["current"])

    make_stale(harness)
    for response in (
        client.delete(f"/v1/auth/sessions/{other_id}"),
        client.post("/v1/auth/sessions/revoke-others"),
    ):
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "reauthentication_required"
    assert other.get("/v1/me").status_code == 200

    # Ending the current session is signing out: no step-up.
    assert client.delete(f"/v1/auth/sessions/{current_id}").status_code == 204
    assert client.get("/v1/me").status_code == 401


def test_a_user_cannot_revoke_someone_elses_session(harness: Harness) -> None:
    ada = harness.user("ada@example.com")
    bob = harness.user("bob@example.com", name="Bob")
    (bob_session,) = bob.get("/v1/auth/sessions").json()["items"]
    response = ada.delete(f"/v1/auth/sessions/{bob_session['id']}")
    assert response.status_code == 404
    assert bob.get("/v1/me").status_code == 200


# --- step-up and MFA ---------------------------------------------------------------------


def make_stale(harness: Harness) -> None:
    harness.sql(
        "UPDATE sessions SET recent_auth_at = now() - interval '11 minutes',"
        " mfa_verified_at = mfa_verified_at - interval '11 minutes'"
    )


def test_sensitive_actions_need_recent_authentication(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    make_stale(harness)
    refused = client.post("/v1/auth/mfa/totp/setup")
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "reauthentication_required"
    assert harness.me(client)["recent_auth_expires_at"] is None

    wrong = client.post("/v1/auth/reauthenticate", json={"password": "not the password"})
    assert wrong.status_code == 401
    assert client.post("/v1/auth/reauthenticate", json={"password": PASSWORD}).status_code == 204
    assert harness.me(client)["recent_auth_expires_at"] is not None
    assert client.post("/v1/auth/mfa/totp/setup").status_code == 200
    assert "auth.reauthenticated" in harness.audit_types()


def enable_totp(harness: Harness, client: TestClient) -> tuple[TOTP, list[str]]:
    setup = client.post("/v1/auth/mfa/totp/setup")
    assert setup.status_code == 200, setup.text
    body = setup.json()
    assert body["otpauth_uri"].startswith("otpauth://totp/Zoralogic:")
    totp = TOTP(body["secret"])
    # The previous time step is still accepted, which leaves the current one for sign-in.
    # Near the end of a step it would be too old on arrival, so wait for the next one.
    left = 30 - time.time() % 30
    if left < 2:
        time.sleep(left + 0.05)
    confirm = client.post("/v1/auth/mfa/totp/confirm", json={"code": totp.at(time.time() - 30)})
    assert confirm.status_code == 200, confirm.text
    codes: list[str] = confirm.json()["recovery_codes"]
    assert len(codes) == 10
    return totp, codes


def test_totp_sign_in_flow(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    totp, _ = enable_totp(harness, client)
    assert client.get("/v1/auth/mfa").json() == {
        "totp_enabled": True,
        "recovery_codes_remaining": 10,
    }

    browser = harness.browser()
    first = browser.post(
        "/v1/auth/sign-in", json={"email": "ada@example.com", "password": PASSWORD}
    )
    assert first.json() == {"status": "mfa_required"}
    assert "zl_session" not in browser.cookies
    assert "zl_mfa" in browser.cookies
    assert browser.get("/v1/me").status_code == 401

    code = totp.now()
    second = browser.post("/v1/auth/sign-in/mfa", json={"code": code})
    assert second.status_code == 200
    assert second.json() == {"status": "signed_in"}
    assert browser.get("/v1/me").status_code == 200

    # The same code cannot be used again (replay), even in a new sign-in.
    third = harness.browser()
    third.post("/v1/auth/sign-in", json={"email": "ada@example.com", "password": PASSWORD})
    replay = third.post("/v1/auth/sign-in/mfa", json={"code": code})
    assert replay.status_code == 401
    assert replay.json()["error"]["code"] == "invalid_credentials"


def test_recovery_code_works_once(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    _, codes = enable_totp(harness, client)
    stored = [row[0] for row in harness.sql("SELECT code_hash FROM recovery_codes")]
    assert len(stored) == 10
    assert all(value.startswith("$argon2id$") for value in stored)
    for expected in (200, 401):
        browser = harness.browser()
        browser.post("/v1/auth/sign-in", json={"email": "ada@example.com", "password": PASSWORD})
        response = browser.post("/v1/auth/sign-in/mfa", json={"code": codes[0]})
        assert response.status_code == expected
    assert "auth.mfa.recovery_code_used" in harness.audit_types()
    assert client.get("/v1/auth/mfa").json()["recovery_codes_remaining"] == 9


def test_mfa_challenge_expires_and_dies_after_five_wrong_codes(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    totp, _ = enable_totp(harness, client)

    browser = harness.browser()
    browser.post("/v1/auth/sign-in", json={"email": "ada@example.com", "password": PASSWORD})
    harness.sql(
        "UPDATE auth_tokens SET expires_at = now() - interval '1 second' "
        "WHERE purpose = 'mfa_challenge'"
    )
    assert browser.post("/v1/auth/sign-in/mfa", json={"code": totp.now()}).status_code == 401

    browser = harness.browser()
    browser.post("/v1/auth/sign-in", json={"email": "ada@example.com", "password": PASSWORD})
    for _ in range(5):
        assert browser.post("/v1/auth/sign-in/mfa", json={"code": "000000"}).status_code in (
            401,
            429,
        )
    (row,) = harness.sql(
        "SELECT used_at IS NOT NULL FROM auth_tokens WHERE purpose = 'mfa_challenge' "
        "ORDER BY id DESC LIMIT 1"
    )
    assert row[0] is True


def test_disable_totp_and_regenerate_recovery_codes(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    totp, codes = enable_totp(harness, client)

    regenerated = client.post("/v1/auth/mfa/recovery-codes")
    assert regenerated.status_code == 200
    assert set(regenerated.json()["recovery_codes"]).isdisjoint(codes)

    make_stale(harness)
    # A password alone neither removes the second factor nor gives new recovery codes.
    assert client.post("/v1/auth/reauthenticate", json={"password": PASSWORD}).status_code == 204
    for refused in (client.delete("/v1/auth/mfa/totp"), client.post("/v1/auth/mfa/recovery-codes")):
        assert refused.status_code == 403
        assert refused.json()["error"]["code"] == "mfa_required"
    assert client.post("/v1/auth/reauthenticate", json={"code": totp.now()}).status_code == 204
    assert client.delete("/v1/auth/mfa/totp").status_code == 204
    assert harness.sql("SELECT mfa_verified_at, mfa_method FROM sessions") == [(None, None)]
    assert client.get("/v1/auth/mfa").json() == {
        "totp_enabled": False,
        "recovery_codes_remaining": 0,
    }
    types = harness.audit_types()
    assert {"auth.mfa.enabled", "auth.mfa.disabled", "auth.mfa.recovery_codes_regenerated"} <= set(
        types
    )


def test_totp_secret_is_stored_encrypted(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    secret = client.post("/v1/auth/mfa/totp/setup").json()["secret"]
    (row,) = harness.sql("SELECT secret_encrypted FROM mfa_totp")
    assert secret.encode() not in bytes(row[0])


def test_mfa_enable_rotates_the_session(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    before = client.cookies["zl_session"]
    enable_totp(harness, client)
    assert client.cookies["zl_session"] != before
    assert client.get("/v1/me").status_code == 200


def assert_rotated(harness: Harness, client: TestClient, before: str) -> None:
    assert client.cookies["zl_session"] != before
    assert client.get("/v1/me").status_code == 200
    stale = harness.browser()
    stale.cookies.set("zl_session", before)
    assert stale.get("/v1/me").status_code == 401


def test_reauthentication_and_mfa_disable_rotate_the_session(harness: Harness) -> None:
    client = harness.user("ada@example.com")
    enable_totp(harness, client)

    before = client.cookies["zl_session"]
    assert client.post("/v1/auth/reauthenticate", json={"password": PASSWORD}).status_code == 204
    assert_rotated(harness, client, before)

    before = client.cookies["zl_session"]
    assert client.delete("/v1/auth/mfa/totp").status_code == 204
    assert_rotated(harness, client, before)


# --- me -----------------------------------------------------------------------------------


def test_me_reports_the_user_memberships_and_active_organization(harness: Harness) -> None:
    client = harness.user("ada@example.com", name="Ada")
    me = harness.me(client)
    assert me["user"]["email"] == "ada@example.com"
    assert me["user"]["email_verified"] is True
    assert me["user"]["mfa_enabled"] is False
    (membership,) = me["memberships"]
    assert membership["role"] == "owner"
    assert membership["organization"]["personal"] is True
    assert me["active_organization_id"] == membership["organization"]["id"]

    renamed = client.patch("/v1/me", json={"display_name": "  Countess  "})
    assert renamed.status_code == 200
    assert renamed.json()["user"]["display_name"] == "Countess"
