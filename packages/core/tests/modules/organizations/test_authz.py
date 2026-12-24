"""Role matrix (docs/specs/organizations.md §2): default deny."""

import pytest

from aiplc_core.modules.organizations import Action, Role, is_allowed

EXPECTED = {
    Role.OWNER: set(Action),
    Role.ADMIN: {
        Action.READ,
        Action.WORK_ON_PROJECTS,
        Action.RENAME_ORGANIZATION,
        Action.MANAGE_MEMBERS,
        Action.MANAGE_TARGETS,
        Action.REQUEST_DEPLOYMENTS,
        Action.APPROVE_DEPLOYMENTS,
        Action.STOP_DEPLOYMENTS,
    },
    Role.MEMBER: {
        Action.READ,
        Action.WORK_ON_PROJECTS,
        Action.REQUEST_DEPLOYMENTS,
        Action.STOP_DEPLOYMENTS,
    },
}


@pytest.mark.parametrize("role", list(Role))
@pytest.mark.parametrize("action", list(Action))
def test_matrix(role: Role, action: Action) -> None:
    assert is_allowed(role, action) is (action in EXPECTED[role])
