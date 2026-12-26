"""Tenant-scoped specification preparation and budgeted model calls."""

from __future__ import annotations

import asyncio
import hashlib
import json
import math
import uuid
from collections.abc import Callable, Sequence
from dataclasses import asdict, dataclass
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_agent import engine, providers
from aiplc_agent.tools.propose_plant import scripted_proposal, sorting_spec
from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.errors import (
    NotFoundError,
    OrganizationSuspendedError,
    ValidationFailedError,
)
from aiplc_core.kernel.logging import get_logger
from aiplc_core.modules.organizations import require_active
from aiplc_core.modules.plants import ProjectPlant, simulator_errors
from aiplc_core.modules.projects import ProjectService
from aiplc_core.modules.runs import AgentProgram, AgentStopError, Run, RunsModule, plan_for
from aiplc_core.modules.usage import BudgetError, BudgetGuard, Ceiling
from aiplc_ladder import LadderInvalidError, LadderTooLargeError
from aiplc_ladder.building import coil, nc, no, parallel, rung, series
from aiplc_simulator.loader import Plant
from aiplc_simulator.registry import PlantRegistry

from .bench import bench, validate
from .config import AgentConfig, conversation, generation, provider_key, scripted_allowed
from .models import LogEntry, Round, Snapshot

log = get_logger("aiplc.agent")

# The most text kept of a first answer that no program version could hold.
MAX_KEPT_ANSWER = 256 * 1024

# The scripted model (AIPLC_AI_FAKE, agent.v1): development and CI only.
FAIL_FIRST = "first attempt fails"
FIXTURE_BAD = {
    "tank-fill-drain": "known-bad/stuck-switch-ignored.ladder.json",
    "motor-start-stop": "known-bad/no-latch.ladder.json",
    "wastewater-sbr": "known-bad/sensor-always-trusted.ladder.json",
}
# A sequence without a plant: its specification and the ladder that passes its bench.
MIXER_SPEC = json.loads(
    (engine.ROOT / "schemas/examples/io-spec/valid-batch-mixer.json").read_text()
)
MIXER_LADDER = "schemas/examples/ladder/valid-batch-mixer.json"


def _start_check(step: str, text: str, output: str) -> dict[str, Any]:
    return {
        "steps": [step],
        "scenarios": [
            {
                "id": "normal",
                "description": "Start",
                "duration_s": 6,
                "actions": [{"at_s": 3, "press": "START_PB"}],
            }
        ],
        "assertions": [
            {
                "id": "A1",
                "text": text,
                "expression": f"eventually({output}, within: 1s) after START_PB",
            }
        ],
    }


FIXTURE_CHECKS = {
    "tank-fill-drain": _start_check(
        "Fill to high, drain to low, repeat until STOP.", "Fill on start", "INLET"
    ),
    "motor-start-stop": _start_check(
        "Run the motor from START until STOP.", "The motor starts promptly", "MOTOR"
    ),
    "wastewater-sbr": _start_check(
        "Feed, aerate, settle, decant and desludge.", "START begins the feed", "P1_FEED"
    ),
}


def _conveyor(*, stops: bool) -> dict[str, Any]:
    """START latches the conveyor; ``stops`` is whether the emergency stop drops it."""
    latch = parallel(no("START"), no("MOTOR"))
    logic = series(latch, nc("ESTOP")) if stops else latch
    comment = "START latches the conveyor until the emergency stop."
    return {
        "variables": [],
        "rungs": [rung(logic, coil("MOTOR"), id="conveyor", comment=comment)],
        "explanation": "START latches the conveyor until emergency stop.",
    }


def _reference(path: str, about: str) -> dict[str, Any]:
    ladder: dict[str, Any] = json.loads((engine.ROOT / path).read_text())
    written = {key: ladder.get(key, []) for key in ("variables", "times", "rungs")}
    return {**written, "explanation": about}


@dataclass(frozen=True)
class Answer:
    """What a model said, how often it was asked and what all the attempts were charged."""

    text: str
    unusable: str | None
    attempts: int
    inputs: int
    outputs: int
    cost_usd_micros: int


@dataclass(frozen=True)
class StAnswer:
    """The plain ST baseline's one answer: a program, or why there is none."""

    program: engine.StCandidate | None
    reason: str | None
    answer: Answer


@dataclass(frozen=True)
class RoundRecord:
    number: int
    program_id: uuid.UUID
    result: dict[str, Any] | None


@dataclass(frozen=True)
class CallRecord:
    round: int
    #: ``accepted``, ``refused``, ``unusable`` or the category that stopped the run.
    result: str | None
    attempts: int


@dataclass(frozen=True)
class AgentHistory:
    """What an agent run did, for the evaluation module."""

    calls: tuple[CallRecord, ...]
    rounds: tuple[RoundRecord, ...]


@dataclass(frozen=True)
class TaskScript:
    """What the scripted model answers for a benchmark task (development and CI only)."""

    first: dict[str, Any]
    repaired: dict[str, Any]
    source: str


class AgentService:
    def __init__(
        self, kernel: Kernel, projects: ProjectService, plants: PlantRegistry, runs: RunsModule
    ):
        self.kernel = kernel
        self.projects = projects
        self.plants = plants
        self.runs = runs
        self.budget = BudgetGuard(kernel)
        #: Set by the evaluation module, which owns the benchmark tasks.
        self.task_script: Callable[[str], TaskScript | None] = lambda plant_id: None

    def pins(self) -> dict[str, Any]:
        """The settings a new run keeps to its end."""
        return self.config().model_dump(mode="json")

    def config(self) -> AgentConfig:
        return generation(self.kernel.settings)

    def _config_of(self, run: Run) -> AgentConfig:
        # Runs created before the pins existed follow the server's settings.
        return AgentConfig.model_validate(run.agent_config) if run.agent_config else self.config()

    async def store_task(
        self, db: AsyncSession, org: uuid.UUID, project: uuid.UUID, spec: dict[str, Any]
    ) -> uuid.UUID:
        """A benchmark task's specification as a confirmed version."""
        validate(spec)
        snap = Snapshot(project_id=project, organization_id=org, spec=spec, suspicious=False)
        db.add(snap)
        await db.flush()
        return snap.id

    async def prepare(
        self, db: AsyncSession, org: uuid.UUID, spec_id: uuid.UUID, plant_id: str | None
    ) -> tuple[uuid.UUID, Plant]:
        snap = await db.scalar(
            select(Snapshot).where(Snapshot.id == spec_id, Snapshot.organization_id == org)
        )
        if not snap:
            raise NotFoundError()
        test = bench(snap.spec)
        if plant_id is None:
            return snap.project_id, test
        if plant_id.startswith("composed-"):
            return snap.project_id, await ProjectPlant.confirmed(
                db, snap.project_id, spec_id, plant_id
            )
        plant = self._plant(plant_id)
        if plant.spec.io != test.spec.io or plant.spec.interlocks != test.spec.interlocks:
            raise ValidationFailedError(
                "The plant I/O or interlocks differ from the specification."
            )
        return snap.project_id, plant

    def _plant(self, plant_id: str) -> Plant:
        """A plant the agent may work on. One with real process times is refused: the agent uses its
        base plant, and the result is verified on the other by a normal run (runs.v1 section 12)."""
        with simulator_errors():
            plant = self.plants.get(plant_id)
        if plant.spec.rig_time_of is not None:
            raise ValidationFailedError(
                f"“{plant.spec.name}” has real process times, so the agent does not use it. Choose"
                f" {plant.spec.rig_time_of!r}, then run the program on this plant yourself."
            )
        return plant

    def pinned(self, plant_id: str | None) -> dict[str, Any] | None:
        """The I/O map and interlocks of the chosen reference plant (io-spec.v1)."""
        if plant_id is None:
            return None
        document = self._plant(plant_id).document
        if document is None:
            raise NotFoundError()
        return {
            "id": plant_id,
            "name": document["name"],
            "io": document["io"],
            "interlocks": document.get("interlocks", []),
        }

    def pin(self, draft: dict[str, Any], plant_id: str | None) -> dict[str, Any]:
        """The draft with the chosen plant's I/O and interlocks, whatever it said before."""
        plant = self.pinned(plant_id)
        if plant is None:
            return draft
        return {**draft, "io": plant["io"], "interlocks": plant["interlocks"]}

    def fixture(self, payload: str) -> str:
        """Deterministic development fixtures. Never choose a source path from model text."""
        request: dict[str, Any] = json.loads(payload)
        data: dict[str, Any] = request["data"]
        if request["stage"] == "propose_plant":
            return scripted_proposal()
        if request["stage"] == "spec":
            if not data["messages"]:
                return engine.Reply(
                    text="Should the machine latch on START until stopped?", draft=None
                ).model_dump_json()
            said = str([*data["messages"], data["message"]]).lower()
            chosen: dict[str, Any] = data.get("plant") or {}
            plant_id: str | None = chosen.get("id")
            if plant_id is None and "wastewater" in said:
                plant_id = "wastewater-sbr"
            elif plant_id is None and "tank" in said:
                plant_id = "tank-fill-drain"
            spec = engine.EXAMPLE
            if plant_id in FIXTURE_CHECKS:
                spec = {**self.pin(spec, plant_id), **FIXTURE_CHECKS[plant_id]}
            elif plant_id is None and "conveyor" in said and "sort" in said:
                spec = sorting_spec()
            elif plant_id is None and "mixer" in said:
                spec = MIXER_SPEC
            if FAIL_FIRST in said:
                spec = {**spec, "assumptions": [f"Scripted model: the {FAIL_FIRST}."]}
            return engine.Reply(text="Review the I/O and sequence.", draft=spec).model_dump_json()
        return json.dumps(self._fixture_ladder(request["stage"], data))

    def _fixture_ladder(self, stage: str, data: dict[str, Any]) -> dict[str, Any]:
        plant = data["plant"]
        script = self.task_script(plant) if plant else None
        if script is not None:
            return script.first if stage == "generate" else script.repaired
        fail = stage == "generate" and FAIL_FIRST in str(data["spec"]["assumptions"])
        if plant in FIXTURE_BAD:
            file = FIXTURE_BAD[plant] if fail else "golden.ladder.json"
            return _reference(f"plants/{plant}/{file}", f"Reference fixture for {plant}")
        if data["spec"]["io"] == MIXER_SPEC["io"]:
            return _reference(MIXER_LADDER, "Fill, heat, mix and drain, one step at a time.")
        if plant and plant.startswith("composed-"):
            result = _conveyor(stops=not fail)
            result["rungs"].append(
                rung(
                    series(no("MOTOR"), no("EYE"), nc("ESTOP")),
                    coil("DIVERT"),
                    id="sort",
                    comment="Divert detected items.",
                )
            )
            return result
        return _conveyor(stops=not fail)

    def _fixture_source(self, payload: str) -> str:
        script = self.task_script(json.loads(payload)["data"]["plant"])
        if script is None:
            raise AgentStopError("provider_error")
        return json.dumps({"source": script.source, "explanation": "Scripted baseline."})

    async def converse(
        self, org: uuid.UUID, user: uuid.UUID, payload: str, conversation_id: uuid.UUID
    ) -> str:
        """One answer of the specification conversation; empty when it cannot be used."""
        config = conversation(self.kernel.settings)
        request = providers.Request(engine.system_prompt(config.prompt_version), payload)
        answer = await self.call(org, user, request, config, conversation=conversation_id)
        return answer.text

    async def call(
        self,
        org: uuid.UUID,
        user: uuid.UUID,
        request: providers.Request,
        config: AgentConfig,
        *,
        conversation: uuid.UUID | None = None,
        run: uuid.UUID | None = None,
        benchmark: uuid.UUID | None = None,
    ) -> Answer:
        """Ask once, and again (twice at most) when the provider fails. Raises AgentStopError."""
        s = self.kernel.settings
        model, key = config.model, provider_key(s, config.provider)
        ip, op = config.input_usd_per_million, config.output_usd_per_million
        allowed = scripted_allowed(s) if config.scripted else bool(key)
        if not model or not config.ready or not allowed:
            raise AgentStopError("provider_error")
        limit = config.max_output_tokens
        # The scripted model is charged at the configured prices too (0 unless set).
        maximum = math.ceil((providers.request_bytes(request) + 4096) * ip + limit * op)
        ceiling = None
        if benchmark is not None and config.spending_limit_usd_micros is not None:
            ceiling = Ceiling(benchmark, config.spending_limit_usd_micros, config.sweep_peer)
        charged = 0
        for attempt in range(3):
            async with self.kernel.session_factory() as check_db:
                try:
                    await require_active(check_db, org)
                except OrganizationSuspendedError:
                    raise AgentStopError("ai_paused", attempt) from None
            if run is not None and attempt:
                async with self.kernel.session_factory() as db:
                    if await self.runs.runs.cancel_requested(db, run):
                        raise AgentStopError("cancelled", attempt)
            try:
                ref = await self.budget.reserve(
                    user=user,
                    org=org,
                    run=run,
                    conversation=conversation,
                    provider=config.provider,
                    model=model,
                    maximum=maximum,
                    ceiling=ceiling,
                )
            except BudgetError as exc:
                raise AgentStopError(str(exc), attempt) from None
            if config.scripted:
                script = self._fixture_source if request.tool == providers.ST_TOOL else self.fixture
                text = await asyncio.to_thread(script, request.content)
                found = providers.Completion(text, len(request.content) // 4, len(text) // 4)
            else:
                try:
                    found = await providers.complete(
                        config.provider, key, model, request, limit, config.timeout_seconds
                    )
                except Exception as exc:
                    status = getattr(exc, "status_code", None)
                    # Never the message: it can hold the prompt.
                    log.warning("agent.provider_failed", status=status, error=type(exc).__name__)
                    if isinstance(status, int) and status >= 400:
                        # An error status instead of an answer: nothing was generated.
                        await self.budget.settle(ref, 0, 0, 0)
                    else:
                        charged += maximum  # unknown, so the reservation stays
                    if status in (400, 401, 403, 404, 422) or attempt == 2:
                        raise AgentStopError("provider_error", attempt + 1) from None
                    await asyncio.sleep(2**attempt)
                    continue
            cost = math.ceil(found.inputs * ip + found.outputs * op)
            await self.budget.settle(ref, found.inputs, found.outputs, cost)
            if found.unusable:
                # Never repaired by guessing; an empty answer fails its parser.
                log.warning("agent.answer_unusable", reason=found.unusable, model=model)
            return Answer(
                found.text,
                found.unusable,
                attempt + 1,
                found.inputs,
                found.outputs,
                charged + cost,
            )
        raise AgentStopError("provider_error", 3)

    @staticmethod
    def _request_data(
        spec: dict[str, Any], plant_id: str, scenarios: Sequence[dict[str, Any]]
    ) -> dict[str, Any]:
        """What the first request of every program holds, for the agent and for the ST baseline.

        The fields of a scenario are put in a fixed order: a plan read back from the database has
        another one, and the two requests must hold the same bytes (benchmark.md section 2).
        """
        fields = ("id", "description", "faults", "duration_ms")
        return {
            "spec": spec,
            "plant": plant_id,
            "scenarios": [{name: scenario[name] for name in fields} for scenario in scenarios],
            "feedback": {},
        }

    async def structured_text(
        self,
        db: AsyncSession,
        *,
        org: uuid.UUID,
        user: uuid.UUID,
        spec_id: uuid.UUID,
        plant: Plant,
        config: AgentConfig,
        benchmark: uuid.UUID,
    ) -> StAnswer:
        """The benchmark's plain ST baseline: the agent's first request, one answer in ST."""
        snap = await db.scalar(
            select(Snapshot).where(Snapshot.id == spec_id, Snapshot.organization_id == org)
        )
        if snap is None:
            raise NotFoundError()
        request = providers.Request(
            engine.st_prompt(engine.ST_PROMPT_VERSION),
            engine.prompt(
                "generate",
                **self._request_data(snap.spec, plant.id, plan_for(plant)["scenarios"]),
            ),
            providers.ST_TOOL,
        )
        answer = await self.call(org, user, request, config, benchmark=benchmark)
        if answer.unusable:
            return StAnswer(None, answer.unusable, answer)
        try:
            return StAnswer(engine.structured_text(answer.text), None, answer)
        except (ValueError, RecursionError):
            return StAnswer(None, "unreadable", answer)

    async def generate(self, run: Run, number: int, feedback: dict[str, Any]) -> AgentProgram:
        """A valid ladder for this round. A refused one is asked again with its problems."""
        user = run.created_by_user_id
        if user is None or run.spec_version_id is None:
            raise AgentStopError("provider_error")
        async with self.kernel.session_factory() as db:
            snap = await db.get(Snapshot, run.spec_version_id)
        if (
            not snap
            or snap.organization_id != run.organization_id
            or snap.project_id != run.project_id
        ):
            raise AgentStopError("provider_error")
        engine.tool("get_scenario", {}, stage="get_scenario")
        faults = tuple(f for scenario in run.plan["scenarios"] for f in scenario["faults"])
        for fault in faults:
            engine.tool("inject_fault", {"fault_id": fault}, stage="inject_fault", faults=faults)
        config = self._config_of(run)
        data = self._request_data(snap.spec, run.plant_id, run.plan["scenarios"])
        if run.verification_level == "composed_plant":
            data["components"] = run.plan["bench"]["components"]
        data["feedback"] = feedback
        io = engine.ladder_io(snap.spec["io"])
        while True:
            payload = engine.prompt("generate" if number == 1 else "repair", **data)
            entry: dict[str, Any] = {
                "round": number,
                "suspicious": snap.suspicious,
                "prompt_version": config.prompt_version,
                "prompt_sha256": hashlib.sha256(payload.encode()).hexdigest(),
            }
            first = number == 1 and "rejected" not in data
            if "rejected" in data:
                entry["ladder_problems"] = [p["code"] for p in data["rejected"]["problems"]]
            async with self.kernel.session_factory.begin() as db:
                row = LogEntry(run_id=run.id, entry=entry)
                db.add(row)
            request = providers.Request(
                engine.system_prompt(config.prompt_version), payload, providers.LADDER_TOOL
            )
            try:
                answer = await self.call(
                    run.organization_id,
                    user,
                    request,
                    config,
                    run=run.id,
                    benchmark=run.benchmark_id,
                )
            except AgentStopError as exc:
                await self._log_result(
                    row.id, {**entry, "result": str(exc), "attempts": exc.attempts}
                )
                raise
            entry["attempts"] = answer.attempts
            kept = answer.text if first else None
            if answer.unusable:
                entry |= {"result": "unusable", "reason": answer.unusable}
                await self._log_result(row.id, entry)
                raise AgentStopError("no_usable_program")
            try:
                candidate = engine.render_ladder(answer.text, io)
            except LadderInvalidError as error:
                problems = [asdict(problem) for problem in error.problems[:20]]
                entry |= {"result": "refused", "problems": [p["code"] for p in problems]}
                await self._log_result(row.id, entry, kept)
                await self._allow_retry(run.id, config.ladder_retries)
                data["rejected"] = {"answer": json.loads(answer.text), "problems": problems}
            except (ValueError, RecursionError, LadderTooLargeError) as error:
                reason = "too_large" if isinstance(error, LadderTooLargeError) else "unreadable"
                entry |= {"result": "unusable", "reason": reason}
                await self._log_result(row.id, entry, kept)
                raise AgentStopError("no_usable_program") from None
            else:
                await self._log_result(row.id, {**entry, "result": "accepted"})
                return AgentProgram(candidate.ladder, candidate.explanation)

    async def _log_result(
        self, entry_id: uuid.UUID, entry: dict[str, Any], answer: str | None = None
    ) -> None:
        if answer is not None:
            # Postgres stores neither NUL nor half of a surrogate pair.
            readable = answer.replace("\0", "\ufffd").encode("utf-8", "replace")[:MAX_KEPT_ANSWER]
            answer = readable.decode("utf-8", "ignore")
        async with self.kernel.session_factory.begin() as db:
            await db.execute(
                update(LogEntry).where(LogEntry.id == entry_id).values(entry=entry, answer=answer)
            )

    async def _allow_retry(self, run_id: uuid.UUID, allowed: int) -> None:
        """Whether the run may still ask for another ladder. The log holds the count."""
        async with self.kernel.session_factory() as db:
            if await self.runs.runs.cancel_requested(db, run_id):
                raise AgentStopError("cancelled")
            used = await db.scalar(
                select(func.count())
                .select_from(LogEntry)
                .where(LogEntry.run_id == run_id, LogEntry.entry.has_key("ladder_problems"))
            )
        if (used or 0) >= allowed:
            log.warning("agent.ladder_retries_used", run_id=str(run_id))
            raise AgentStopError("no_usable_program")

    async def history(self, db: AsyncSession, run_id: uuid.UUID) -> AgentHistory:
        entries = await db.scalars(
            select(LogEntry.entry).where(LogEntry.run_id == run_id).order_by(LogEntry.id)
        )
        rounds = await db.scalars(
            select(Round).where(Round.run_id == run_id).order_by(Round.number)
        )
        return AgentHistory(
            calls=tuple(
                CallRecord(e["round"], e.get("result"), e.get("attempts", 0)) for e in entries
            ),
            rounds=tuple(RoundRecord(r.number, r.program_id, r.result) for r in rounds),
        )

    async def failed_round(
        self, db: AsyncSession, program_id: uuid.UUID
    ) -> tuple[uuid.UUID, RoundRecord] | None:
        """The newest finished round that wrote this version and failed, with its run's id."""
        rounds = await db.scalars(
            select(Round)
            .where(Round.program_id == program_id, Round.result.is_not(None))
            .order_by(Round.id.desc())
        )
        for r in rounds:
            if r.result is not None and engine.rank(r.result) != (0, 0):
                return r.run_id, RoundRecord(r.number, r.program_id, r.result)
        return None

    async def record(
        self, db: AsyncSession, run: Run, number: int, program: uuid.UUID, explanation: str
    ) -> None:
        db.add(Round(run_id=run.id, number=number, program_id=program, explanation=explanation))

    async def evaluate(
        self, db: AsyncSession, run: Run, number: int, result: dict[str, Any]
    ) -> int | None:
        engine.tool("check_assertions", {}, stage="check_assertions")
        rows = list(
            await db.scalars(select(Round).where(Round.run_id == run.id).order_by(Round.number))
        )
        controller = engine.LoopController(self._config_of(run).round_cap)
        for row in rows[:-1]:
            if row.result is None:
                raise AgentStopError("internal")
            controller.evaluate(row.result)
        rows[-1].result = result
        return controller.evaluate(result)
