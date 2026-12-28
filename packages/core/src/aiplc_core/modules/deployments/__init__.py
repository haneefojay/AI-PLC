"""Deployments module: targets, approvals at the rig, and the site worker
(docs/specs/deploy-protocol.md, ADR-0021). This file is its public interface (ADR-0017 rule 2).

The API routers serve members and never talk to a runtime. ``aiplc_worker site`` builds a
``SiteWorker``, the only code that does.
"""

from aiplc_core.modules.deployments import models  # noqa: F401  # pyright: ignore[reportUnusedImport] - registers the tables
from aiplc_core.modules.deployments.api import router
from aiplc_core.modules.deployments.module import DeploymentsModule, build
from aiplc_core.modules.deployments.site import SiteLockedError, SiteRuntime, SiteWorker

from . import account as account

__all__ = [
    "DeploymentsModule",
    "SiteLockedError",
    "SiteRuntime",
    "SiteWorker",
    "build",
    "router",
]
