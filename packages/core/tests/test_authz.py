"""Role matrix (docs/specs/organizations.md §2): default deny."""

import pytest

from aiplc_core.authz import Action, is_allowed
from aiplc_core.db.models import Role

EXPECTED = {
    Role.OWNER: set(Action),
    Role.ADMIN: {
        Action.READ,
        Action.WORK_ON_PROJECTS,
        Action.RENAME_ORGANIZATION,
        Action.MANAGE_MEMBERS,
    },
    Role.MEMBER: {Action.READ, Action.WORK_ON_PROJECTS},
}


@pytest.mark.parametrize("role", list(Role))
@pytest.mark.parametrize("action", list(Action))
def test_matrix(role: Role, action: Action) -> None:
    assert is_allowed(role, action) is (action in EXPECTED[role])
