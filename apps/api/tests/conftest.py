"""API test harness: the real app on the test database and Redis, with an in-memory job queue.

``harness`` builds a fresh app per test. Emails run through the real job (render, idempotency
check, delivery row) on Taskiq's in-memory broker and land in ``harness.mail``. Each
``harness.browser()`` is a separate cookie jar on the app's one event loop, like a second
browser. Requests carry the trusted Origin by default and go over https, so Secure cookies work.
"""

from __future__ import annotations

import re
from collections.abc import Generator, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any

import pytest
import sqlalchemy as sa
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine

from aiplc_api.main import create_app
from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.jobs import TaskiqJobQueue, create_memory_queue
from aiplc_core.kernel.mail.job import EmailJobContext
from aiplc_core.kernel.mail.render import RenderedEmail
from aiplc_core.kernel.mail.sender import MemoryMailSender
from aiplc_core.modules import register_jobs

ORIGIN = "http://localhost:3000"
BASE_URL = "https://testserver"
PASSWORD = "correct horse battery staple"
TOKEN_IN_LINK = re.compile(r"#token=([A-Za-z0-9_\-]+)")


def make_settings(database_url: str, redis_url: str, **overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "database_url": database_url,
        "redis_url": redis_url,
        "mail_suppress_send": True,
        "trusted_origins": [ORIGIN],
        "web_base_url": ORIGIN,
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)  # type: ignore[call-arg]


@dataclass
class Harness:
    app: FastAPI
    main: TestClient
    mail: MemoryMailSender
    queue: TaskiqJobQueue
    db: Engine
    settings: Settings
    _browsers: list[TestClient] = field(default_factory=list[TestClient])

    def browser(self, *, origin: str | None = ORIGIN) -> TestClient:
        """A new cookie jar on the running app (shares its event loop)."""
        headers = {"Origin": origin} if origin else {}
        client = TestClient(self.app, base_url=BASE_URL, headers=headers)
        client.portal = self.main.portal
        self._browsers.append(client)
        return client

    # --- mail -----------------------------------------------------------------------------

    def mails_to(self, address: str) -> list[RenderedEmail]:
        return [email for to, email in self.mail.sent if to.lower() == address.lower()]

    def last_mail(self, address: str) -> RenderedEmail:
        mails = self.mails_to(address)
        assert mails, f"no email was sent to {address}"
        return mails[-1]

    def token_from_last_mail(self, address: str) -> str:
        match = TOKEN_IN_LINK.search(self.last_mail(address).text)
        assert match, "the email has no token link"
        return match.group(1)

    # --- accounts -------------------------------------------------------------------------

    def register(
        self, client: TestClient, email: str, *, password: str = PASSWORD, name: str = "Ada"
    ) -> None:
        response = client.post(
            "/v1/auth/register",
            json={"email": email, "password": password, "display_name": name},
        )
        assert response.status_code == 202, response.text

    def verify(self, client: TestClient, email: str) -> None:
        token = self.token_from_last_mail(email)
        response = client.post("/v1/auth/email-verification", json={"token": token})
        assert response.status_code == 204, response.text

    def sign_in(self, client: TestClient, email: str, *, password: str = PASSWORD) -> None:
        response = client.post("/v1/auth/sign-in", json={"email": email, "password": password})
        assert response.status_code == 200, response.text
        assert response.json() == {"status": "signed_in"}

    def user(
        self, email: str, *, name: str = "Ada", verified: bool = True, accepted: bool = True
    ) -> TestClient:
        """A new browser signed in as a newly registered (and by default verified) user."""
        client = self.browser()
        self.register(client, email, name=name)
        if verified:
            self.verify(client, email)
        self.sign_in(client, email)
        if accepted:
            self.accept_policies(client)
        return client

    def accept_policies(self, client: TestClient) -> None:
        versions = self.me(client)["policy"]
        versions.pop("accepted_at")
        assert client.post("/v1/me/terms", json=versions).status_code == 204

    def me(self, client: TestClient) -> dict[str, Any]:
        response = client.get("/v1/me")
        assert response.status_code == 200, response.text
        body: dict[str, Any] = response.json()
        return body

    # --- database -------------------------------------------------------------------------

    def sql(self, statement: str, **params: Any) -> list[sa.Row[Any]]:
        with self.db.begin() as connection:
            result = connection.execute(sa.text(statement), params)
            return list(result) if result.returns_rows else []

    def audit_types(self) -> list[str]:
        return [row[0] for row in self.sql("SELECT event_type FROM audit_events ORDER BY id")]


@contextmanager
def open_harness(db: Engine, settings: Settings) -> Generator[Harness]:
    queue = create_memory_queue(await_inplace=True)
    register_jobs(queue)
    app = create_app(settings, queue=queue)
    mail = MemoryMailSender()
    kernel = app.state.kernel
    queue.set_context(EmailJobContext(kernel.session_factory, kernel.box, mail))
    with TestClient(app, base_url=BASE_URL, headers={"Origin": ORIGIN}) as main:
        harness = Harness(app=app, main=main, mail=mail, queue=queue, db=db, settings=settings)
        yield harness
        for client in harness._browsers:  # pyright: ignore[reportPrivateUsage]
            client.close()


@pytest.fixture
def harness(db: Engine, database_url: str, redis_url: str) -> Iterator[Harness]:
    with open_harness(db, make_settings(database_url, redis_url)) as opened:
        yield opened
