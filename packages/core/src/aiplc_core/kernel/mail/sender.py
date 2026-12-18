"""Send rendered emails over SMTP with fastapi-mail (multipart: plain text and HTML)."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol

from fastapi_mail import (
    ConnectionConfig,
    FastMail,
    MessageSchema,
    MessageType,
    MultipartSubtypeEnum,
)
from pydantic import NameEmail, SecretStr

from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.mail.render import RenderedEmail


class MailSender(Protocol):
    async def send(self, to: str, email: RenderedEmail) -> None: ...


class SmtpMailSender:
    def __init__(self, settings: Settings) -> None:
        username = settings.smtp_username or ""
        password = settings.smtp_password or SecretStr("")
        self._config = ConnectionConfig(
            MAIL_USERNAME=username,
            MAIL_PASSWORD=password,
            MAIL_FROM=settings.mail_from,
            MAIL_FROM_NAME=settings.mail_from_name,
            MAIL_SERVER=settings.smtp_host,
            MAIL_PORT=settings.smtp_port,
            MAIL_STARTTLS=settings.smtp_starttls,
            MAIL_SSL_TLS=settings.smtp_ssl_tls,
            USE_CREDENTIALS=bool(username),
            SUPPRESS_SEND=1 if settings.mail_suppress_send else 0,
            VALIDATE_CERTS=True,
        )
        self._mail = FastMail(self._config)

    async def send(self, to: str, email: RenderedEmail) -> None:
        message = MessageSchema(
            recipients=[NameEmail(name="", email=to)],
            subject=email.subject,
            body=email.text,
            alternative_body=email.html,
            subtype=MessageType.plain,
            multipart_subtype=MultipartSubtypeEnum.alternative,
        )
        await self._mail.send_message(message)


@dataclass
class MemoryMailSender:
    """Collects messages instead of sending them (tests)."""

    sent: list[tuple[str, RenderedEmail]] = field(default_factory=list[tuple[str, RenderedEmail]])

    async def send(self, to: str, email: RenderedEmail) -> None:
        self.sent.append((to, email))
