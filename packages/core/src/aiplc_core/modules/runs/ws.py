"""``run-events.v1``: a run's events over a WebSocket (docs/specs/run-events.md).

The handshake is checked like an HTTP request (session cookie, trusted ``Origin``, the run in
the session's active organisation). Rejections accept the socket, send one ``error`` frame and
close with the spec's code. Then: subscribe to the run's channel, replay stored events after
``after_seq``, and forward live ones, skipping any ``seq`` already sent and filling any gap
from the database. The socket closes with 1000 after ``completed``.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import uuid
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from redis.asyncio.client import PubSub

from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.errors import ERROR_CATALOGUE, ErrorCode, NotFoundError
from aiplc_core.kernel.ids import uuid7
from aiplc_core.kernel.logging import get_logger
from aiplc_core.modules.identity import IdentityModule, policy_status
from aiplc_core.modules.organizations import default_organization_id, membership_for
from aiplc_core.modules.runs import events
from aiplc_core.modules.runs.events import EventType
from aiplc_core.modules.runs.models import RunStatus
from aiplc_core.modules.runs.module import RunsModule

log = get_logger("aiplc.runs.ws")

events_router = APIRouter(tags=["runs"])

#: With no live message for this long, the stored events are checked (a missed publish).
POLL_SECONDS = 5.0
#: Close codes (run-events.md section 1).
CLOSE_CODES: dict[ErrorCode, int] = {
    ErrorCode.UNAUTHORIZED: 4401,
    ErrorCode.FORBIDDEN: 4403,
    ErrorCode.POLICY_ACCEPTANCE_REQUIRED: 4403,
    ErrorCode.NOT_FOUND: 4404,
    ErrorCode.VALIDATION_ERROR: 4422,
    ErrorCode.INTERNAL_ERROR: 1011,
    ErrorCode.SERVICE_UNAVAILABLE: 1011,
}


class _Reject(Exception):  # noqa: N818 - control flow
    def __init__(self, code: ErrorCode, message: str | None = None) -> None:
        super().__init__(code.value)
        self.code = code
        self.message = message or ERROR_CATALOGUE[code][1]


async def _reject(websocket: WebSocket, reject: _Reject) -> None:
    _, _, retryable = ERROR_CATALOGUE[reject.code]
    frame = {
        "type": "error",
        "error": {
            "code": reject.code.value,
            "message": reject.message,
            "retryable": retryable,
            "request_id": str(uuid7()),
        },
    }
    with contextlib.suppress(Exception):
        await websocket.send_json(frame)
        await websocket.close(code=CLOSE_CODES[reject.code])


async def _authorize(
    websocket: WebSocket, run_id_text: str, after_seq_text: str | None
) -> tuple[uuid.UUID, int] | None:
    """Return the authorised cursor, or None when the client has the final event."""
    kernel: Kernel = websocket.app.state.kernel
    settings = kernel.settings
    origin = websocket.headers.get("origin")
    if origin is None or origin not in settings.trusted_origins:
        raise _Reject(ErrorCode.FORBIDDEN, "This origin is not allowed.")
    token = websocket.cookies.get(settings.session_cookie_name)
    if not token:
        raise _Reject(ErrorCode.UNAUTHORIZED)
    try:
        after_seq = int(after_seq_text) if after_seq_text is not None else 0
    except ValueError:
        after_seq = -1
    if after_seq < 0:
        raise _Reject(ErrorCode.VALIDATION_ERROR, "after_seq must be an integer of at least 0.")
    try:
        run_id = uuid.UUID(run_id_text)
    except ValueError:
        raise _Reject(ErrorCode.NOT_FOUND, "Run not found.") from None

    identity: IdentityModule = websocket.app.state.modules.identity
    runs: RunsModule = websocket.app.state.modules.runs
    async with kernel.session_factory() as db:
        resolved = await identity.sessions.resolve(db, token)
        if resolved is None:
            raise _Reject(ErrorCode.UNAUTHORIZED)
        session, user = resolved
        if (await policy_status(db, user.id)).accepted_at is None:
            raise _Reject(ErrorCode.POLICY_ACCEPTANCE_REQUIRED)
        organization_id: uuid.UUID | None = None
        if session.active_organization_id is not None:
            with contextlib.suppress(NotFoundError):
                organization, _ = await membership_for(db, user.id, session.active_organization_id)
                organization_id = organization.id
        if organization_id is None:
            organization_id = await default_organization_id(db, user)
        if organization_id is None:
            raise _Reject(ErrorCode.NOT_FOUND, "Run not found.")
        try:
            run = await runs.runs.get(db, organization_id, run_id)
        except NotFoundError:
            raise _Reject(ErrorCode.NOT_FOUND, "Run not found.") from None
        # The terminal transition and its completed event commit together.
        if RunStatus(run.status).terminal and after_seq >= run.last_event_seq:
            return None
    return run_id, after_seq


class _Stream:
    def __init__(
        self, websocket: WebSocket, kernel: Kernel, run_id: uuid.UUID, after_seq: int
    ) -> None:
        self.websocket = websocket
        self.kernel = kernel
        self.run_id = run_id
        self.last_sent = after_seq
        self.finished = False

    async def send(self, event: dict[str, Any]) -> None:
        seq = int(event["seq"])
        if seq <= self.last_sent:
            return
        if seq > self.last_sent + 1:
            await self.catch_up()
            if seq <= self.last_sent:
                return
        await self.websocket.send_json(event)
        self.last_sent = seq
        if event["type"] == EventType.COMPLETED.value:
            self.finished = True

    async def catch_up(self) -> None:
        """Send every stored event after the last one sent."""
        while not self.finished:
            async with self.kernel.session_factory() as db:
                batch = await events.stored_after(db, self.run_id, self.last_sent)
            if not batch:
                return
            for event in batch:
                await self.websocket.send_json(event)
                self.last_sent = int(event["seq"])
                if event["type"] == EventType.COMPLETED.value:
                    self.finished = True
                    return

    async def follow(self, pubsub: PubSub) -> None:
        while not self.finished:
            message: dict[str, Any] | None = await pubsub.get_message(  # pyright: ignore[reportUnknownVariableType]
                ignore_subscribe_messages=True, timeout=POLL_SECONDS
            )
            if message is None:
                await self.catch_up()
                continue
            try:
                event = json.loads(message["data"])
            except (KeyError, TypeError, ValueError):
                continue
            if isinstance(event, dict) and "seq" in event:
                await self.send(event)  # pyright: ignore[reportUnknownArgumentType]


async def _drain_client(websocket: WebSocket) -> None:
    """Messages from the client are ignored; this returns when the client goes away."""
    with contextlib.suppress(WebSocketDisconnect, RuntimeError):
        while True:
            await websocket.receive_text()


@events_router.websocket("/v1/runs/{run_id}/events")
async def run_events(websocket: WebSocket, run_id: str) -> None:
    await websocket.accept()
    try:
        cursor = await _authorize(websocket, run_id, websocket.query_params.get("after_seq"))
    except _Reject as reject:
        await _reject(websocket, reject)
        return
    except Exception:
        log.exception("run_events.authorize_failed")
        await _reject(websocket, _Reject(ErrorCode.INTERNAL_ERROR))
        return

    if cursor is None:
        await websocket.close(code=1000)
        return

    authorized_run, after_seq = cursor
    kernel: Kernel = websocket.app.state.kernel
    stream = _Stream(websocket, kernel, authorized_run, after_seq)
    pubsub: PubSub = kernel.redis.pubsub()  # pyright: ignore[reportUnknownMemberType]
    try:
        await pubsub.subscribe(events.channel(authorized_run))
    except Exception:
        log.warning("run_events.subscribe_failed", run_id=str(authorized_run))
        await _reject(websocket, _Reject(ErrorCode.SERVICE_UNAVAILABLE))
        return
    client = asyncio.create_task(_drain_client(websocket))
    follow: asyncio.Task[None] | None = None
    try:
        await stream.catch_up()
        if not stream.finished:
            follow = asyncio.create_task(stream.follow(pubsub))
            await asyncio.wait({client, follow}, return_when=asyncio.FIRST_COMPLETED)
            if follow.done():
                follow.result()
        if stream.finished:
            await websocket.close(code=1000)
    except (WebSocketDisconnect, RuntimeError):
        pass
    except Exception:
        log.exception("run_events.failed", run_id=str(authorized_run))
        await _reject(websocket, _Reject(ErrorCode.SERVICE_UNAVAILABLE))
    finally:
        for task in (client, follow):
            if task is not None:
                task.cancel()
                with contextlib.suppress(BaseException):
                    await task
        with contextlib.suppress(Exception):
            await pubsub.unsubscribe()  # pyright: ignore[reportUnknownMemberType]
            await pubsub.aclose()
