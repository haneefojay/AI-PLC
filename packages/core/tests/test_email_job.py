"""The email job (ADR-0015 rule 3): sealed payloads, one send per send key, no silent drops."""

import asyncio
import base64
from collections.abc import AsyncIterator
from typing import Any

import pytest
import sqlalchemy as sa
from sqlalchemy.engine import Engine
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.crypto import SecretBox
from aiplc_core.kernel.db.engine import create_engine, create_session_factory
from aiplc_core.kernel.jobs import PermanentJobError
from aiplc_core.kernel.mail.job import EmailJobContext, send_email
from aiplc_core.kernel.mail.outbox import queue_email
from aiplc_core.kernel.mail.sender import MemoryMailSender
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules.identity import EmailTemplate as Template


class RecordingQueue:
    def __init__(self, *, fail: bool = False) -> None:
        self.jobs: list[tuple[str, dict[str, Any]]] = []
        self.fail = fail

    async def enqueue(self, job: str, payload: dict[str, Any]) -> None:
        if self.fail:
            raise ConnectionError("redis down")
        self.jobs.append((job, payload))


@pytest.fixture
async def factory(db: Engine, database_url: str) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_engine(Settings(_env_file=None), url=database_url)  # type: ignore[call-arg]
    yield create_session_factory(engine)
    await engine.dispose()


BOX = SecretBox(b"k" * 32)


async def queued_payload(factory: async_sessionmaker[AsyncSession]) -> dict[str, Any]:
    queue = RecordingQueue()
    async with factory() as session:
        uow = UnitOfWork(session, queue)
        queue_email(
            uow,
            BOX,
            template=Template.VERIFY_EMAIL,
            to="ada@example.com",
            context={
                "display_name": "Ada",
                "link": "https://app.example/verify-email#token=SECRET123",
                "expires_in": "24 hours",
            },
            send_key="verify_email:token-1",
        )
        assert queue.jobs == []  # nothing before the commit
        await uow.commit()
    ((job, payload),) = queue.jobs
    assert job == "email.send"
    return payload


async def test_payload_hides_the_address_and_the_token(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    payload = await queued_payload(factory)
    raw = repr(payload) + base64.b64decode(payload["sealed"]).decode("latin-1")
    assert "ada@example.com" not in raw
    assert "SECRET123" not in raw
    assert payload["send_key"] == "verify_email:token-1"


async def test_a_redelivered_job_sends_once(
    factory: async_sessionmaker[AsyncSession], db: Engine
) -> None:
    payload = await queued_payload(factory)
    sender = MemoryMailSender()
    context = EmailJobContext(factory, BOX, sender)
    await send_email(payload, context)
    await send_email(payload, context)  # redelivery
    assert len(sender.sent) == 1
    to, email = sender.sent[0]
    assert to == "ada@example.com"
    assert "SECRET123" in email.text and "SECRET123" in email.html
    with db.connect() as connection:
        rows = connection.execute(sa.text("SELECT send_key, template FROM email_deliveries"))
        assert [tuple(row) for row in rows] == [("verify_email:token-1", "verify_email")]


async def test_concurrent_deliveries_of_the_same_job_send_once(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    payload = await queued_payload(factory)
    sender = MemoryMailSender()
    context = EmailJobContext(factory, BOX, sender)
    await asyncio.gather(*(send_email(payload, context) for _ in range(5)))
    assert len(sender.sent) == 1


async def test_a_failed_send_records_nothing_so_the_retry_sends(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    payload = await queued_payload(factory)

    class Failing(MemoryMailSender):
        async def send(self, to: str, email: Any) -> None:
            raise ConnectionError("smtp down")

    with pytest.raises(ConnectionError):
        await send_email(payload, EmailJobContext(factory, BOX, Failing()))
    sender = MemoryMailSender()
    await send_email(payload, EmailJobContext(factory, BOX, sender))
    assert len(sender.sent) == 1


async def test_an_unreadable_payload_is_a_permanent_failure(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    payload = await queued_payload(factory)
    other_box = SecretBox(b"x" * 32)
    with pytest.raises(PermanentJobError):
        await send_email(payload, EmailJobContext(factory, other_box, MemoryMailSender()))


async def test_rollback_drops_queued_jobs_and_enqueue_failures_do_not_fail_the_commit(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    queue = RecordingQueue()
    async with factory() as session:
        uow = UnitOfWork(session, queue)
        queue_email(uow, BOX, template=Template.ACCOUNT_EXISTS, to="a@example.com", context={})
        await uow.rollback()
        await uow.commit()
    assert queue.jobs == []

    async with factory() as session:
        uow = UnitOfWork(session, RecordingQueue(fail=True))
        queue_email(uow, BOX, template=Template.ACCOUNT_EXISTS, to="a@example.com", context={})
        await uow.commit()  # logged, not raised: the user can ask for the email again
