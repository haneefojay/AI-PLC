"""The second factor on a session (docs/specs/auth.md section 7.4): what an approval asks for."""

from __future__ import annotations

import time
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from aiplc_core.modules.identity import RecentMfaDep

from ...conftest import PASSWORD, Harness, make_settings, open_harness
from .test_auth import enable_totp, make_stale


@pytest.fixture
def probe(db: Engine, database_url: str, redis_url: str) -> Iterator[Harness]:
    """The app with one more endpoint, which needs the second factor and nothing else."""
    with open_harness(db, make_settings(database_url, redis_url)) as harness:

        @harness.app.get("/probe")
        async def needs_the_second_factor(auth: RecentMfaDep) -> dict[str, str | None]:
            return {"method": auth.session.mfa_method}

        yield harness


def refusal(client: TestClient) -> str:
    response = client.get("/probe")
    assert response.status_code == 403, response.text
    return response.json()["error"]["code"]


def step_up(client: TestClient, **credential: str) -> int:
    return client.post("/v1/auth/reauthenticate", json=credential).status_code


def test_without_two_step_verification_it_has_to_be_set_up(probe: Harness) -> None:
    ada = probe.user("ada@example.com")
    assert refusal(ada) == "mfa_setup_required"
    assert step_up(ada, password=PASSWORD) == 204
    assert refusal(ada) == "mfa_setup_required"
    enable_totp(probe, ada)  # setting it up proves it
    assert ada.get("/probe").json() == {"method": "totp"}


def test_a_password_is_never_enough_and_a_code_lasts_ten_minutes(probe: Harness) -> None:
    ada = probe.user("ada@example.com")
    totp, _ = enable_totp(probe, ada)
    make_stale(probe)
    assert refusal(ada) == "mfa_required"
    assert step_up(ada, password=PASSWORD) == 204
    assert probe.me(ada)["recent_auth_expires_at"] is not None
    assert probe.me(ada)["recent_mfa_expires_at"] is None
    assert refusal(ada) == "mfa_required"

    code = totp.now()
    assert step_up(ada, code=code) == 204
    assert ada.get("/probe").json() == {"method": "totp"}
    assert probe.me(ada)["recent_mfa_expires_at"] is not None
    make_stale(probe)
    assert refusal(ada) == "mfa_required"
    assert step_up(ada, code=code) == 401, "a code works once"
    assert refusal(ada) == "mfa_required"


def test_an_old_code_is_refused(probe: Harness) -> None:
    ada = probe.user("ada@example.com")
    totp, _ = enable_totp(probe, ada)
    make_stale(probe)
    assert step_up(ada, code=totp.at(time.time() - 120)) == 401
    assert refusal(ada) == "mfa_required"


def test_a_recovery_code_works_once_and_is_recorded(probe: Harness) -> None:
    ada = probe.user("ada@example.com")
    _, codes = enable_totp(probe, ada)
    make_stale(probe)
    assert step_up(ada, code=codes[0]) == 204
    assert ada.get("/probe").json() == {"method": "recovery_code"}
    make_stale(probe)
    assert step_up(ada, code=codes[0]) == 401
    assert refusal(ada) == "mfa_required"
    rows = probe.sql(
        "SELECT metadata FROM audit_events WHERE event_type='auth.reauthenticated' ORDER BY id"
    )
    assert [row[0] for row in rows] == [{"method": "recovery_code"}]
    assert "auth.mfa.recovery_code_used" in probe.audit_types()


def test_the_proof_belongs_to_the_session_that_gave_it(probe: Harness) -> None:
    ada = probe.user("ada@example.com")
    totp, _ = enable_totp(probe, ada)
    browser = probe.browser()
    browser.post("/v1/auth/sign-in", json={"email": "ada@example.com", "password": PASSWORD})
    assert browser.get("/probe").status_code == 401
    assert browser.post("/v1/auth/sign-in/mfa", json={"code": totp.now()}).status_code == 200
    assert browser.get("/probe").json() == {"method": "totp"}, "a sign-in with a code is a proof"
    probe.sql(
        "UPDATE sessions SET mfa_verified_at = NULL, mfa_method = NULL"
        " WHERE id = (SELECT max(id::text)::uuid FROM sessions)"
    )
    assert refusal(browser) == "mfa_required"
    assert ada.get("/probe").status_code == 200
