"""The sandbox driver: protocol limits and validation, live sampling, and whole jobs run
over real Modbus TCP against the fake runtime (docs/specs/sandbox-protocol.md)."""

from __future__ import annotations

import asyncio
import io
import json
import socket
from pathlib import Path
from typing import Any, Self

import pytest
from jsonschema import Draft202012Validator

from aiplc_simulator.driver.main import LiveSampler, Writer, run_job, serve, signal_infos
from aiplc_simulator.driver.protocol import (
    MAX_INBOUND_LINE,
    MAX_OUTBOUND_LINE,
    Done,
    DriverError,
    Job,
    ProtocolError,
    Ready,
    SamplesChunk,
    ScenarioStarted,
    SignalInfo,
    Stop,
    TraceChunk,
    TraceEnd,
    chunk_text,
    dump_line,
    parse_inbound,
    parse_outbound,
)
from aiplc_simulator.loader import Plant
from aiplc_simulator.runner import PreparedProgram
from aiplc_simulator.trace import Trace, canonical_json, canonical_sha256

SCHEMA = json.loads(
    (Path(__file__).parents[3] / "schemas" / "sandbox-message.schema.json").read_text("utf-8")
)
VALIDATOR = Draft202012Validator(SCHEMA)


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port: int = probe.getsockname()[1]
        return port


def make_job(plant: Plant, program: PreparedProgram, **overrides: Any) -> Job:
    fields: dict[str, Any] = {
        "run_id": "run-1",
        "plant": plant.document,
        "plant_version": plant.version,
        "scenarios": ["short"],
        "seed": 0,
        "program": {
            "source": program.source,
            "sha256": program.sha256,
            "compiler": {"name": "strucpp", "version": "1.0.0"},
            "files": program.compiled.files,
        },
        "runtime": {
            "url": "https://127.0.0.1:8443",
            "username": "run-admin",
            "password": "a-long-per-run-password",
            "ca_pem": "unused by the fake runtime",
            "image": "fake",
        },
        "modbus_port": free_port(),
        "live": {"sample_every_steps": 2, "chunk_ms": 500},
    }
    fields.update(overrides)
    return Job.model_validate(fields)


class Capture(io.BytesIO):
    def messages(self) -> list[Any]:
        return [parse_outbound(line) for line in self.getvalue().splitlines()]


# --- protocol ----------------------------------------------------------------------------


def test_every_message_model_validates_against_the_schema(
    short_plant: Plant, prepared_program: PreparedProgram
) -> None:
    job = make_job(short_plant, prepared_program, modbus_port=1502)
    signal = SignalInfo(name="START_PB", kind="input", type="BOOL")
    messages = [
        job,
        Stop(),
        Ready(runtime_version="v4.4.1"),
        ScenarioStarted(
            scenario="short",
            index=0,
            total=1,
            faults=[],
            duration_ms=5000,
            step_ms=50,
            signals=[signal],
        ),
        SamplesChunk(scenario="short", t_ms=[0, 100], values={"START_PB": [False, True]}),
        TraceChunk(scenario="short", index=0, data="{}"),
        TraceEnd(scenario="short", chunks=1, bytes=2, sha256="a" * 64),
        DriverError(code="plant_not_polled", message="…", scenario="short"),
        Done(),
    ]
    for message in messages:
        errors = list(VALIDATOR.iter_errors(message.model_dump(mode="json")))  # pyright: ignore[reportUnknownMemberType]
        assert not errors, (message.type, [e.message for e in errors])


def test_lines_over_the_limit_are_refused() -> None:
    with pytest.raises(ProtocolError):
        parse_inbound(b"x" * (MAX_INBOUND_LINE + 1))
    with pytest.raises(ProtocolError):
        parse_outbound(b"x" * (MAX_OUTBOUND_LINE + 1))
    with pytest.raises(ProtocolError):
        dump_line(TraceChunk(scenario="s", index=0, data="é" * 200_000), limit=MAX_OUTBOUND_LINE)


@pytest.mark.parametrize(
    "line",
    [
        b"not json",
        b'{"type": "ready", "v": 1}',  # missing field
        b'{"type": "ready", "v": 2, "runtime_version": "x"}',  # wrong version
        b'{"type": "passed", "v": 1}',  # unknown type
        b'{"type": "done", "v": 1, "extra": true}',  # unknown field
    ],
)
def test_invalid_lines_are_protocol_errors(line: bytes) -> None:
    with pytest.raises(ProtocolError):
        parse_outbound(line)


def test_a_trace_chunk_of_worst_case_text_fits_one_line() -> None:
    text = "\u00e9\u2603" * 400_000  # characters that JSON escapes to six bytes each
    for piece in chunk_text(text):
        assert (
            len(dump_line(TraceChunk(scenario="s", index=0, data=piece), limit=MAX_OUTBOUND_LINE))
            <= MAX_OUTBOUND_LINE
        )
    assert "".join(chunk_text(text)) == text


# --- live sampling -----------------------------------------------------------------------


def test_live_samples_are_decimated_and_chunked() -> None:
    out = Capture()
    sampler = LiveSampler(Writer(out), "short", step_ms=50, every=2, chunk_ms=500)
    for index in range(25):
        sampler(index, {"A": index % 2 == 0, "B": index})
    sampler.flush()
    chunks = [m for m in out.messages() if isinstance(m, SamplesChunk)]
    t_ms = [t for chunk in chunks for t in chunk.t_ms]
    assert t_ms == [i * 50 for i in range(0, 25, 2)]  # every second step: 10 per second
    assert [len(c.t_ms) for c in chunks] == [5, 5, 3]  # 500 ms per chunk
    assert chunks[0].values["B"] == [0, 2, 4, 6, 8]


def test_signal_infos_follow_trace_order(short_plant: Plant) -> None:
    names = [s.name for s in signal_infos(short_plant)]
    assert names[: len(short_plant.spec.io)] == [p.tag for p in short_plant.spec.io]
    assert all(s.kind == "state" for s in signal_infos(short_plant)[len(short_plant.spec.io) :])


# --- whole jobs over Modbus ----------------------------------------------------------------


def runtime_factory(fake_runtime_cls: type[Any], **kwargs: Any) -> Any:
    class SandboxFake(fake_runtime_cls):  # type: ignore[misc, valid-type]
        async def version(self) -> str:
            return "fake"

        async def __aenter__(self) -> Self:
            return self

        async def __aexit__(self, *exc: object) -> None:
            await self.stop()

    def make(job: Job) -> Any:
        return SandboxFake(**kwargs)

    return make


async def test_a_job_streams_samples_and_a_trace_the_worker_can_verify(
    short_plant: Plant, prepared_program: PreparedProgram, fake_runtime_cls: type[Any]
) -> None:
    out = Capture()
    job = make_job(short_plant, prepared_program)
    await run_job(job, Writer(out), runtime_factory=runtime_factory(fake_runtime_cls))
    messages = out.messages()
    assert isinstance(messages[0], Ready)
    assert isinstance(messages[1], ScenarioStarted)
    assert any(isinstance(m, SamplesChunk) for m in messages)
    chunks = [m for m in messages if isinstance(m, TraceChunk)]
    end = messages[-1]
    assert isinstance(end, TraceEnd)
    text = "".join(c.data for c in chunks)
    assert end.chunks == len(chunks)
    assert end.sha256 == canonical_sha256(text)
    assert end.bytes == len(text.encode("utf-8"))
    trace = Trace.model_validate_json(text)
    assert canonical_json(trace) == text  # the worker recomputes it exactly
    assert trace.outcome == "passed"
    assert trace.provenance.program_sha256 == prepared_program.sha256


async def test_a_plant_that_does_not_match_its_version_is_refused(
    short_plant: Plant, prepared_program: PreparedProgram, fake_runtime_cls: type[Any]
) -> None:
    job = make_job(short_plant, prepared_program, plant_version="sha256:" + "0" * 64)
    reader = asyncio.StreamReader()
    reader.feed_data(job.model_dump_json().encode() + b"\n")
    reader.feed_eof()
    out = Capture()
    status = await serve(
        reader,
        Writer(out),
        lambda j, w: run_job(j, w, runtime_factory=runtime_factory(fake_runtime_cls)),
    )
    assert status == 1
    assert out.messages() == [
        DriverError(
            code="plant_mismatch",
            message="The plant does not match its pinned version.",
            scenario=None,
        )
    ]


async def test_a_plc_that_never_polls_ends_with_an_error_not_a_trace(
    short_plant: Plant, prepared_program: PreparedProgram, fake_runtime_cls: type[Any]
) -> None:
    job = make_job(short_plant, prepared_program)
    reader = asyncio.StreamReader()
    reader.feed_data(job.model_dump_json().encode() + b"\n")
    out = Capture()
    status = await serve(
        reader,
        Writer(out),
        lambda j, w: run_job(j, w, runtime_factory=runtime_factory(fake_runtime_cls, poll=False)),
    )
    reader.feed_eof()
    assert status == 1
    last = out.messages()[-1]
    assert isinstance(last, DriverError)
    assert (last.code, last.scenario) == ("plant_not_polled", "short")
    assert not any(isinstance(m, TraceEnd) for m in out.messages())


async def test_stop_cancels_the_job_and_ends_with_done(
    short_plant: Plant, prepared_program: PreparedProgram
) -> None:
    job = make_job(short_plant, prepared_program)
    reader = asyncio.StreamReader()
    reader.feed_data(job.model_dump_json().encode() + b"\n")
    started = asyncio.Event()

    async def forever(job: Job, writer: Writer) -> None:
        started.set()
        await asyncio.sleep(3600)

    out = Capture()
    serving = asyncio.create_task(serve(reader, Writer(out), forever))
    await started.wait()
    reader.feed_data(Stop().model_dump_json().encode() + b"\n")
    assert await asyncio.wait_for(serving, 5) == 0
    assert out.messages() == [Done()]


@pytest.mark.parametrize("first", [b"", b"garbage\n", Stop().model_dump_json().encode() + b"\n"])
async def test_no_valid_job_first_is_an_error(first: bytes) -> None:
    reader = asyncio.StreamReader()
    reader.feed_data(first)
    reader.feed_eof()
    out = Capture()
    assert await serve(reader, Writer(out)) == 1
    assert isinstance(out.messages()[0], DriverError)
