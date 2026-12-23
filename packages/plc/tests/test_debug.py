"""The bounded debug reader against a scripted runtime (ADR-0019 section 5)."""

from __future__ import annotations

import asyncio
import json
import struct
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

import pytest
from websockets.asyncio.server import ServerConnection, serve

import aiplc_plc.debug as debug
from aiplc_plc.debug import (
    DebugReader,
    DebugReadError,
    WatchedVariable,
    parse_reading,
    read_command,
    watched_variables,
)

WATCHED = (
    WatchedVariable("MOTOR", "BOOL", 0, 3),
    WatchedVariable("LEVEL", "INT", 0, 5),
    WatchedVariable("T1.ET", "TIME", 1, 258),
)


def leaf(path: str, kind: str, index: int = 0) -> dict[str, object]:
    return {"arrayIdx": 0, "elemIdx": index, "path": path, "type": kind, "size": 1}


def reply(body: bytes, *, status: int = 0x7E, size: int | None = None, scan: int = 7) -> str:
    size = len(body) if size is None else size
    return (struct.pack(">BBHIH", 0x44, status, 2, scan, size) + body).hex(" ")


BODY = struct.pack("<Bhq", 1, -5, 1_500_000_000)


def test_finds_variables_by_name_and_leaves_out_what_it_cannot_read() -> None:
    document = json.dumps(
        {
            "leaves": [
                leaf("MAIN_INST.STEP_FILL", "BOOL", 4),
                leaf("MAIN_INST.T1.ET", "TIME", 9),
                leaf("MAIN_INST.NAME", "STRING", 10),
            ]
        }
    )
    found = watched_variables(document, ["step_fill", "T1.ET", "NAME", "GONE", "step_fill"])
    assert found == (
        WatchedVariable("step_fill", "BOOL", 0, 4),
        WatchedVariable("T1.ET", "TIME", 0, 9),
    )
    for broken in ("", "[]", '{"leaves": [{}]}', '{"leaves": 3}'):
        assert watched_variables(broken, ["T1.ET"]) == ()


def test_one_read_stays_within_one_command_and_one_reply() -> None:
    times = json.dumps({"leaves": [leaf(f"M.T{i}", "TIME", i) for i in range(900)]})
    assert len(watched_variables(times, [f"T{i}" for i in range(900)])) == 500
    bits = json.dumps({"leaves": [leaf(f"M.B{i}", "BOOL", i) for i in range(900)]})
    found = watched_variables(bits, [f"B{i}" for i in range(900)])
    assert len(found) == debug.MAX_WATCHED
    assert len("DEBUG:" + read_command(found)) < 8191


def test_only_ever_asks_to_read() -> None:
    assert read_command(WATCHED) == "44 00 03 00 00 03 00 00 05 01 01 02"


def test_decodes_values() -> None:
    reading = parse_reading(reply(BODY, scan=70_000), WATCHED)
    assert reading.scan == 70_000
    assert reading.values == (True, -5, 1500)
    assert reading.values[0] is True


@pytest.mark.parametrize(
    "data",
    [
        "",
        "zz",
        "44 7e",
        reply(BODY, status=0x81),
        reply(BODY[:-1]),
        reply(BODY + b"\0"),
        reply(BODY, size=4),
        reply(BODY).replace("44", "42", 1),
    ],
)
def test_refuses_a_reply_that_is_not_exactly_what_was_asked(data: str) -> None:
    with pytest.raises(DebugReadError):
        parse_reading(data, WATCHED)


@asynccontextmanager
async def runtime(
    *answers: str | bytes | None, hello: str = '40/api/debug,{"sid":"x"}'
) -> AsyncGenerator[tuple[DebugReader, list[str]]]:
    """A runtime that sends ``answers`` to a read, one frame each; ``None`` stays silent."""
    seen: list[str] = []

    async def handler(socket: ServerConnection) -> None:
        await socket.send('0{"sid":"a"}')
        seen.append(str(await socket.recv()))
        await socket.send(hello)
        async for frame in socket:
            seen.append(str(frame))
            if not str(frame).startswith("42"):
                continue
            for answer in answers:
                if answer is not None:
                    await socket.send(answer)

    async def token() -> str:
        return "the-token"

    async with serve(handler, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        yield DebugReader(f"http://127.0.0.1:{port}", token, WATCHED), seen


def event(data: object) -> str:
    return "42/api/debug," + json.dumps(["debug_response", data])


GOOD = event({"success": True, "data": reply(BODY)})


async def test_reads_over_the_socket_and_answers_keep_alives() -> None:
    async with runtime("2", '42/api/debug,["connected",{}]', GOOD) as (reader, seen):
        async with reader:
            assert (await reader.read()).values == (True, -5, 1500)
            assert (await reader.read()).values == (True, -5, 1500)
        assert seen[0] == '40/api/debug,{"token": "the-token"}'
        assert "3" in seen
        assert not reader.is_open


@pytest.mark.parametrize(
    "answer",
    [
        event({"success": False, "error": "not loaded"}),
        event({"success": True, "data": 5}),
        event("text"),
        event({"success": True, "data": reply(BODY[:-1])}),
        '42/api/debug,["debug_response",',
    ],
)
async def test_a_refused_read_can_be_tried_again(answer: str) -> None:
    async with runtime(answer) as (reader, _), reader:
        with pytest.raises(DebugReadError):
            await reader.read()
        assert reader.is_open


@pytest.mark.parametrize(
    "answers",
    [
        (None,),
        (b"\x00\x01",),
        ("2",) * (debug.MAX_FRAMES_PER_ANSWER + 1),
        (event("x" * debug.MAX_FRAME_BYTES),),
        ("41/api/debug,",),
    ],
    ids=["silent", "binary", "flood", "oversized", "disconnected"],
)
async def test_a_runtime_that_misbehaves_ends_the_connection(
    answers: tuple[str | bytes | None, ...], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(debug, "READ_TIMEOUT_S", 0.2)
    async with runtime(*answers) as (reader, _), reader:
        async with asyncio.timeout(3):
            with pytest.raises(DebugReadError):
                await reader.read()
        assert not reader.is_open
        with pytest.raises(DebugReadError):
            await reader.read()


async def test_a_refused_connection_is_a_read_error() -> None:
    async with runtime(hello='44/api/debug,{"message":"no"}') as (reader, _):
        with pytest.raises(DebugReadError):
            async with reader:
                pass
    with pytest.raises(DebugReadError):  # nothing listens any more
        async with reader:
            pass


def md5_reply(text: str, *, status: str = "7e", end: str = "adde") -> str:
    data = bytes.fromhex(f"45{status}{text.encode().hex()}{end}").hex(" ")
    return event({"success": True, "data": data})


async def test_reads_which_program_runs() -> None:
    digest = "0123456789abcdef" * 2
    async with runtime(md5_reply(digest)) as (reader, seen), reader:
        assert await reader.program_md5() == digest
        assert '"45 de ad 00 00"' in seen[-1]


@pytest.mark.parametrize(
    "answer",
    [
        md5_reply("", status="83", end=""),  # no program runs
        md5_reply("0123"),
        event({"success": False, "error": "not loaded"}),
    ],
)
async def test_an_unnamed_program_is_a_read_error(answer: str) -> None:
    async with runtime(answer) as (reader, _), reader:
        with pytest.raises(DebugReadError):
            await reader.program_md5()
