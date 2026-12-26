"""Server-only operator commands, sharing the web operations and audit transaction."""

import argparse
import asyncio
import getpass
import json
import os
from uuid import UUID

from fastapi.encoders import jsonable_encoder

from aiplc_core.kernel.app import build_kernel, register_kernel_jobs
from aiplc_core.kernel.config import get_settings
from aiplc_core.kernel.errors import AppError, NotFoundError, ValidationFailedError
from aiplc_core.kernel.http.request import RequestMeta
from aiplc_core.kernel.uow import UnitOfWork
from aiplc_core.modules import identity
from aiplc_core.modules.audit import StaffActor, StaffEvent
from aiplc_core.modules.audit import platform as audit
from aiplc_core.modules.identity import platform as accounts
from aiplc_core.modules.runs import platform as runs
from aiplc_core.modules.usage import platform as usage

from .staff import Access, change_role, list_staff, role_for
from .views import overview


def os_user() -> str:
    if os.name == "posix":
        import pwd

        return pwd.getpwuid(os.geteuid()).pw_name
    return getpass.getuser()


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(prog="aiplc-admin")
    commands = root.add_subparsers(dest="command", required=True)
    for name in (
        "grant-role",
        "revoke-role",
        "suspend-user",
        "reactivate-user",
        "revoke-sessions",
        "pause",
        "resume",
        "list-staff",
        "overview",
        "audit",
    ):
        cmd = commands.add_parser(name)
        if name == "audit":
            cmd.add_argument("--event-type")
            cmd.add_argument("--user-id", type=UUID)
            cmd.add_argument("--cursor")
        if name in ("audit", "overview", "list-staff"):
            continue
        cmd.add_argument("--reason", required=True)
        if name in ("pause", "resume"):
            cmd.add_argument("switch", choices=["ai", "runs"])
            cmd.add_argument("--confirm", required=True)
        elif name == "revoke-sessions":
            group = cmd.add_mutually_exclusive_group(required=True)
            group.add_argument("--all", action="store_true")
            group.add_argument("email", nargs="?")
            cmd.add_argument("--confirm")
        else:
            cmd.add_argument("email")
            if name == "grant-role":
                cmd.add_argument("role", choices=["support", "administrator"])
    return root


async def execute(ctx: Access, args: argparse.Namespace) -> object:
    command = args.command
    actor = ctx.actor
    if command == "overview":
        return await overview(ctx)
    if command == "list-staff":
        return await list_staff(ctx)
    if command == "audit":
        return await audit.search(ctx.db, actor, 20, args.cursor, args.event_type, args.user_id)
    if command in ("pause", "resume"):
        if args.confirm != f"{command} {args.switch}":
            raise ValidationFailedError("Confirm the command and switch name.")
        paused = command == "pause"
        if args.switch == "ai":
            await usage.configure(
                ctx.db, actor, ctx.kernel.settings.ai_global_monthly_budget_usd, paused
            )
        else:
            await runs.set_paused(ctx.db, actor, paused)
    elif command == "revoke-sessions" and args.all:
        if args.confirm != "revoke all sessions":
            raise ValidationFailedError("Confirm with 'revoke all sessions'.")
        await accounts.revoke_everyone(ctx.uow, ctx.kernel, actor, None)
    else:
        uid = await identity.user_id_by_email(ctx.db, args.email)
        if not uid:
            raise NotFoundError()
        if command in ("grant-role", "revoke-role"):
            await change_role(ctx, uid, getattr(args, "role", None))
        else:
            action = {
                "suspend-user": StaffEvent.SUSPEND,
                "reactivate-user": StaffEvent.RESTORE,
                "revoke-sessions": StaffEvent.LOGOUT,
            }[command]
            await accounts.act(ctx.uow, ctx.kernel, actor, ctx.identity, uid, action)
    return {"ok": True}


async def run(args: argparse.Namespace) -> object:
    kernel = build_kernel(get_settings())
    register_kernel_jobs(kernel.queue)
    await kernel.startup()
    try:
        async with kernel.session_factory() as db:
            actor = StaffActor(
                None, "administrator", RequestMeta(), getattr(args, "reason", "").strip(), os_user()
            )
            ctx = Access(
                UnitOfWork(db, kernel.jobs),
                kernel,
                identity.build(kernel, role_for=role_for),
                actor,
            )
            answer = await execute(ctx, args)
            await ctx.uow.commit()
            return answer
    finally:
        await kernel.shutdown()


def main() -> None:
    try:
        print(json.dumps(jsonable_encoder(asyncio.run(run(parser().parse_args()))), indent=2))
    except AppError as exc:
        raise SystemExit(exc.message) from None
