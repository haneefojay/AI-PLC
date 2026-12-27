"""Identity's account emails. Their templates live in ``templates/`` next to this file."""

from __future__ import annotations

from enum import StrEnum

from aiplc_core.kernel.mail.render import register_templates


class EmailTemplate(StrEnum):
    ACCOUNT_NOTICE = "account_notice"
    VERIFY_EMAIL = "verify_email"
    PASSWORD_RESET = "password_reset"  # noqa: S105 - a template name
    PASSWORD_CHANGED = "password_changed"  # noqa: S105 - a template name
    ACCOUNT_EXISTS = "account_exists"


register_templates("aiplc_core.modules.identity", EmailTemplate)
