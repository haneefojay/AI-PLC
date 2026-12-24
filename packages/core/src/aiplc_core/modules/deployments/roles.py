"""The one place that decides who may act on targets and deployments (section 4 of the spec).

Platform staff (ADR-0018) may do none of the four actions. B13, which adds staff roles, adds that
refusal here, with a test for each action.
"""

from __future__ import annotations

from aiplc_core.modules.organizations import Action, Membership, require


def require_role(membership: Membership, action: Action) -> None:
    require(membership, action)
