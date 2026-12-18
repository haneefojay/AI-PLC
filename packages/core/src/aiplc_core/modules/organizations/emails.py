"""Organisations' emails. Their templates live in ``templates/`` next to this file."""

from __future__ import annotations

from enum import StrEnum

from aiplc_core.kernel.mail.render import register_templates


class EmailTemplate(StrEnum):
    INVITATION = "invitation"


register_templates("aiplc_core.modules.organizations", EmailTemplate)
