"""The worker's email job: idempotent by send key (ADR-0015 rule 3).

A transaction-scoped advisory lock on the send key stops two workers sending the same email
at once (after a reclaim); the ``email_deliveries`` row, written after a successful send, stops
a redelivered job sending it again. A crash between the SMTP hand-off and that row can still
repeat one email, the unavoidable edge of at-least-once delivery to SMTP.
"""

from __future__ import annotations

import hashlib
import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from aiplc_core.kernel.crypto import DecryptionError, SecretBox
from aiplc_core.kernel.ids import uuid7
from aiplc_core.kernel.jobs import JobSpec, PermanentJobError
from aiplc_core.kernel.logging import get_logger
from aiplc_core.kernel.mail.models import EmailDelivery
from aiplc_core.kernel.mail.outbox import SEND_EMAIL_JOB, open_payload
from aiplc_core.kernel.mail.render import is_registered, render
from aiplc_core.kernel.mail.sender import MailSender

log = get_logger("aiplc.mail.job")

SEND_EMAIL = JobSpec(name=SEND_EMAIL_JOB, timeout_seconds=60, max_attempts=6, base_delay_seconds=5)


@dataclass(frozen=True)
class EmailJobContext:
    session_factory: async_sessionmaker[AsyncSession]
    box: SecretBox
    sender: MailSender


async def send_email(payload: dict[str, Any], context: EmailJobContext) -> None:
    send_key = str(payload["send_key"])
    try:
        template = str(payload["template"])
        if not is_registered(template):
            raise ValueError(template)
        to, variables = open_payload(context.box, payload)
    except (KeyError, ValueError, DecryptionError) as exc:
        raise PermanentJobError(f"unreadable email job: {type(exc).__name__}") from exc
    user_id = uuid.UUID(payload["user_id"]) if payload.get("user_id") else None

    async with context.session_factory() as db, db.begin():
        await db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": _lock_key(send_key)})
        sent = await db.scalar(select(EmailDelivery.id).where(EmailDelivery.send_key == send_key))
        if sent is not None:
            log.info("email.already_sent", template=template, send_key=send_key)
            return
        await context.sender.send(to, render(template, variables))
        await db.execute(
            insert(EmailDelivery)
            .values(
                id=uuid7(),
                send_key=send_key,
                template=template,
                user_id=user_id,
                sent_at=func.now(),
            )
            .on_conflict_do_nothing(index_elements=["send_key"])
        )
    log.info("email.sent", template=template, send_key=send_key)


def _lock_key(send_key: str) -> int:
    # A stable signed 64-bit key for pg_advisory_xact_lock.
    return int.from_bytes(hashlib.sha256(send_key.encode()).digest()[:8], "big", signed=True)
