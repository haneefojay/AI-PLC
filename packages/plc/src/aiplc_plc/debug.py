"""Reading a running program's variables through the runtime's debug interface (ADR-0019).

OpenPLC Runtime v4 answers debug commands on a Socket.IO namespace, ``/api/debug``. The protocol
is described in ``docs/spikes/f6-internal-values.md``. This client sends two commands only, "read
these variables" (``0x44``) and "which program is this" (``0x45``). It has no way to send the
command that forces a variable.

The runtime executes the user's program, so its replies are untrusted: frames, waiting times and
the number of frames per read are limited, and a reply is used only if it has exactly the size of
the variables that were asked for. Anything else is a :class:`DebugReadError`.
"""

from __future__ import annotations

import asyncio
import json
import re
import ssl
import struct
from collections.abc import Awaitable, Callable, Iterable, Sequence
from dataclasses import dataclass
from types import TracebackType
from typing import Any, Literal, Self, cast
from urllib.parse import urlsplit

from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import WebSocketException

from aiplc_plc.errors import PlcError

NAMESPACE = "/api/debug"
#: Largest frame accepted. A full reply is 4 KiB of data as spaced hex text, about 12 KiB.
MAX_FRAME_BYTES = 32 * 1024
#: Frames read while waiting for one answer (the others are keep-alives).
MAX_FRAMES_PER_ANSWER = 8
OPEN_TIMEOUT_S = 5.0
READ_TIMEOUT_S = 1.0
CLOSE_TIMEOUT_S = 0.2

#: One read asks for at most this many variables and bytes, so that it is one command and one
#: reply of the runtime (8191 characters and 4096 bytes).
MAX_WATCHED = 512
MAX_WATCHED_BYTES = 4000

_READ_LIST = 0x44
#: Asks for the MD5 of the program that runs. The argument is a marker that comes back.
_READ_MD5 = "45 de ad 00 00"
_MD5_REPLY = re.compile(r"457e((?:[0-9a-f]{2}){32})(?:adde|dead)")
_OK = 0x7E
_HEADER = struct.Struct(">BBHIH")  # command, status, last index, scan counter, size

WatchType = Literal["BOOL", "INT", "TIME"]
_CODES: dict[str, str] = {"BOOL": "B", "INT": "h", "TIME": "q"}
_NS_PER_MS = 1_000_000

DebugValue = bool | int


class DebugReadError(PlcError):
    """The variables could not be read. A display problem, never a run failure."""


@dataclass(frozen=True)
class WatchedVariable:
    """A variable to read: its name in the program, and its place in the debug map."""

    name: str
    type: WatchType
    array: int
    element: int


@dataclass(frozen=True)
class DebugReading:
    #: The runtime's scan counter when it answered.
    scan: int
    #: One value per watched variable, in their order. A TIME is in milliseconds.
    values: tuple[DebugValue, ...]


def watched_variables(debug_map: str, names: Iterable[str]) -> tuple[WatchedVariable, ...]:
    """Find ``names`` (``MOTOR``, ``T1.Q``) in the compiler's ``debug-map.json``.

    A name that is not there, or has a type the ladder does not use, is left out. So is
    everything past the limits of one read.
    """
    try:
        document = json.loads(debug_map)
        leaves = {
            # The path starts with the program's instance, "MAIN_INST.T1.Q".
            str(leaf["path"]).partition(".")[2].upper(): leaf
            for leaf in document["leaves"]
        }
    except (ValueError, KeyError, TypeError):
        return ()
    watched: list[WatchedVariable] = []
    size = 0
    for name in dict.fromkeys(names):
        leaf = leaves.get(name.upper())
        if leaf is None or leaf.get("type") not in _CODES:
            continue
        size += struct.calcsize("<" + _CODES[leaf["type"]])
        if size > MAX_WATCHED_BYTES or len(watched) == MAX_WATCHED:
            break
        watched.append(
            WatchedVariable(name, leaf["type"], int(leaf["arrayIdx"]), int(leaf["elemIdx"]))
        )
    return tuple(watched)


def read_command(watched: Sequence[WatchedVariable]) -> str:
    """The command as the runtime parses it: hexadecimal bytes separated by spaces."""
    parts = [struct.pack(">BH", _READ_LIST, len(watched))]
    parts += [struct.pack(">BH", v.array, v.element) for v in watched]
    return b"".join(parts).hex(" ")


def parse_reading(data: str, watched: Sequence[WatchedVariable]) -> DebugReading:
    """Check and decode one reply. The runtime skips what it cannot read, so the size must match."""
    try:
        raw = bytes.fromhex(data)
        command, status, _, scan, size = _HEADER.unpack_from(raw)
        body = raw[_HEADER.size :]
        layout = struct.Struct("<" + "".join(_CODES[v.type] for v in watched))
        if command != _READ_LIST or status != _OK or not size == len(body) == layout.size:
            raise DebugReadError("The PLC runtime did not return the variables.")
        numbers = layout.unpack(body)
    except (ValueError, struct.error):
        raise DebugReadError("The PLC runtime sent an unreadable reply.") from None
    values: list[DebugValue] = []
    for variable, number in zip(watched, numbers, strict=True):
        if variable.type == "BOOL":
            values.append(number != 0)
        else:
            values.append(number // _NS_PER_MS if variable.type == "TIME" else number)
    return DebugReading(scan=scan, values=tuple(values))


class DebugReader:
    """One connection that reads the same variables again and again."""

    def __init__(
        self,
        base_url: str,
        token: Callable[[], Awaitable[str]],
        watched: Sequence[WatchedVariable],
        *,
        verify: ssl.SSLContext | bool = True,
    ) -> None:
        url = urlsplit(base_url)
        secure = url.scheme == "https"
        self._uri = (
            f"{'wss' if secure else 'ws'}://{url.netloc}/socket.io/?EIO=4&transport=websocket"
        )
        self._ssl = _context(verify) if secure else None
        self._token = token
        self._watched = tuple(watched)
        self._request = _event("debug_command", {"command": read_command(self._watched)})
        self._socket: ClientConnection | None = None

    async def __aenter__(self) -> Self:
        token = await self._token()
        try:
            async with asyncio.timeout(OPEN_TIMEOUT_S):
                self._socket = await connect(
                    self._uri,
                    ssl=self._ssl,
                    max_size=MAX_FRAME_BYTES,
                    max_queue=2,
                    compression=None,  # nothing the runtime sends can grow after it arrives
                    proxy=None,  # the runtime is local
                    close_timeout=CLOSE_TIMEOUT_S,
                )
                await self._answer("0")
                await self._socket.send(f"40{NAMESPACE}," + json.dumps({"token": token}))
                await self._answer(f"40{NAMESPACE},")
        except (OSError, TimeoutError, WebSocketException) as error:
            await self._close()
            raise DebugReadError("The PLC runtime's debug interface did not open.") from error
        except BaseException:
            await self._close()
            raise
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await self._close()

    async def read(self) -> DebugReading:
        return parse_reading(await self._ask(self._request), self._watched)

    async def program_md5(self) -> str:
        """The MD5 of the source of the program that runs, as written in its ``defines.h``."""
        data = await self._ask(_event("debug_command", {"command": _READ_MD5}))
        match = _MD5_REPLY.fullmatch(data.replace(" ", "").lower())
        if match is None:
            raise DebugReadError("The PLC runtime did not say which program it runs.")
        return bytes.fromhex(match.group(1)).decode("ascii", "replace")

    async def _ask(self, request: str) -> str:
        if self._socket is None:
            raise DebugReadError("The debug interface is not open.")
        try:
            async with asyncio.timeout(READ_TIMEOUT_S):
                await self._socket.send(request)
                frame = await self._answer(f'42{NAMESPACE},["debug_response",')
        except (OSError, TimeoutError, WebSocketException) as error:
            # A late reply would be taken for the next one: this connection is finished.
            await self._close()
            raise DebugReadError("The PLC runtime did not answer in time.") from error
        except DebugReadError:
            await self._close()
            raise
        try:
            payload: Any = json.loads(frame.partition(",")[2])[1]
        except (ValueError, IndexError, RecursionError):
            raise DebugReadError("The PLC runtime sent an unreadable reply.") from None
        reply = cast("dict[str, Any]", payload) if isinstance(payload, dict) else {}
        data = reply.get("data")
        if reply.get("success") is not True or not isinstance(data, str):
            raise DebugReadError("The PLC runtime refused to read the variables.")
        return data

    @property
    def is_open(self) -> bool:
        return self._socket is not None

    async def _answer(self, prefix: str) -> str:
        """The next frame that starts with ``prefix``; answers keep-alives on the way."""
        assert self._socket is not None  # noqa: S101 - callers check
        for _ in range(MAX_FRAMES_PER_ANSWER):
            frame = await self._socket.recv()
            if not isinstance(frame, str):
                break
            if frame.startswith(prefix):
                return frame
            if frame == "2":
                await self._socket.send("3")
            elif frame.startswith((f"44{NAMESPACE}", f"41{NAMESPACE}", "1")):
                break  # refused or disconnected
        raise DebugReadError("The PLC runtime's debug interface did not answer as expected.")

    async def _close(self) -> None:
        socket, self._socket = self._socket, None
        if socket is not None:
            await socket.close()


def _event(name: str, data: dict[str, object]) -> str:
    return f"42{NAMESPACE}," + json.dumps([name, data], separators=(",", ":"))


def _context(verify: ssl.SSLContext | bool) -> ssl.SSLContext:
    if isinstance(verify, ssl.SSLContext):
        return verify
    context = ssl.create_default_context()
    if not verify:  # development only; the caller has logged the warning
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
    return context
