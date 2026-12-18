"""Generic request dependencies: the kernel, settings, database session, unit of work and
request metadata. Module-specific dependencies live in each module's ``deps.py``."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.config import Settings
from aiplc_core.kernel.http.request import RequestMeta, client_ip
from aiplc_core.kernel.uow import UnitOfWork


def get_kernel(request: Request) -> Kernel:
    kernel: Kernel = request.app.state.kernel
    return kernel


KernelDep = Annotated[Kernel, Depends(get_kernel)]


def get_app_settings(kernel: KernelDep) -> Settings:
    return kernel.settings


SettingsDep = Annotated[Settings, Depends(get_app_settings)]


async def get_db(kernel: KernelDep) -> AsyncGenerator[AsyncSession]:
    async with kernel.session_factory() as session:
        yield session


DbDep = Annotated[AsyncSession, Depends(get_db)]


def get_uow(kernel: KernelDep, db: DbDep) -> UnitOfWork:
    return UnitOfWork(db, kernel.queue)


UowDep = Annotated[UnitOfWork, Depends(get_uow)]


def get_request_meta(request: Request, settings: SettingsDep) -> RequestMeta:
    return RequestMeta(
        ip_address=client_ip(request, settings.trusted_proxies),
        user_agent=request.headers.get("user-agent"),
    )


MetaDep = Annotated[RequestMeta, Depends(get_request_meta)]
