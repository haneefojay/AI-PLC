"""Queue an email to be sent by the worker once the transaction commits (auth.md §5).

The payload carries a send key (so a redelivered job never sends twice) and the recipient and
template variables sealed with AES-GCM, so tokens and addresses are not readable in Redis.
"""

from __future__ import annotations

import base64
import json
import uuid
from enum import StrEnum
from typing import Any

from aiplc_core.kernel.crypto import SecretBox
from aiplc_core.kernel.ids import uuid7
from aiplc_core.kernel.uow import UnitOfWork

SEND_EMAIL_JOB = "email.send"
SEAL_PURPOSE = "email-job"


class Template(StrEnum):
    VERIFY_EMAIL = "verify_email"
    PASSWORD_RESET = "password_reset"  # noqa: S105 - a template name
    PASSWORD_CHANGED = "password_changed"  # noqa: S105 - a template name
    ACCOUNT_EXISTS = "account_exists"
    INVITATION = "invitation"


def queue_email(
    uow: UnitOfWork,
    box: SecretBox,
    *,
    template: Template,
    to: str,
    context: dict[str, Any],
    user_id: uuid.UUID | None = None,
    send_key: str | None = None,
) -> str:
    """Add the email to the unit of work; returns its send key.

    Emails tied to a token use ``"<template>:<token id>"`` as the send key; others get a
    fresh one, which still deduplicates redeliveries of the same job.
    """
    key = send_key or f"{template.value}:{uuid7()}"
    sealed = box.seal(
        json.dumps({"to": to, "context": context}).encode("utf-8"), purpose=SEAL_PURPOSE
    )
    uow.enqueue_after_commit(
        SEND_EMAIL_JOB,
        {
            "send_key": key,
            "template": template.value,
            "user_id": str(user_id) if user_id else None,
            "sealed": base64.b64encode(sealed).decode("ascii"),
        },
    )
    return key


def open_payload(box: SecretBox, payload: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    data = json.loads(box.open(base64.b64decode(payload["sealed"]), purpose=SEAL_PURPOSE))
    return str(data["to"]), dict(data["context"])
