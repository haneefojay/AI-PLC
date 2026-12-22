"""Tenant-scoped specification preparation and budgeted model calls."""

from __future__ import annotations

import asyncio
import hashlib
import json
import math
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_agent import engine, providers
from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.config import Environment
from aiplc_core.kernel.errors import NotFoundError, ValidationFailedError
from aiplc_core.modules.plants import simulator_errors
from aiplc_core.modules.projects import ProjectService
from aiplc_core.modules.runs import AgentStopError, Run, RunsModule
from aiplc_core.modules.usage import BudgetError, BudgetGuard
from aiplc_simulator.loader import Plant
from aiplc_simulator.registry import PlantRegistry

from .bench import bench
from .models import LogEntry, Round, Snapshot

# The scripted model (AIPLC_AI_FAKE, agent.v1): development and CI only.
FAIL_FIRST = "first attempt fails"
FIXTURE_BAD = {
    "tank-fill-drain": "known-bad/stuck-switch-ignored.st",
    "motor-start-stop": "known-bad/no-latch.st",
}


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
}
CONVEYOR = """PROGRAM conveyor
VAR
START AT %IX0.0 : BOOL;
ESTOP AT %IX0.1 : BOOL;
MOTOR AT %QX0.0 : BOOL;
END_VAR
MOTOR := (START OR MOTOR) AND NOT ESTOP;
END_PROGRAM
CONFIGURATION Config0
RESOURCE Res0 ON PLC
TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
PROGRAM main_inst WITH main_task : conveyor;
END_RESOURCE
END_CONFIGURATION"""


class AgentService:
    def __init__(
        self, kernel: Kernel, projects: ProjectService, plants: PlantRegistry, runs: RunsModule
    ):
        self.kernel = kernel
        self.projects = projects
        self.plants = plants
        self.runs = runs
        self.budget = BudgetGuard(kernel)
        self.baseline = kernel.settings.ai_baseline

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
        with simulator_errors():
            plant = self.plants.get(plant_id)
        if plant.spec.io != test.spec.io or plant.spec.interlocks != test.spec.interlocks:
            raise ValidationFailedError(
                "The plant I/O or interlocks differ from the specification."
            )
        return snap.project_id, plant

    def pinned(self, plant_id: str | None) -> dict[str, Any] | None:
        """The I/O map and interlocks of the chosen reference plant (io-spec.v1)."""
        if plant_id is None:
            return None
        with simulator_errors():
            document = self.plants.get(plant_id).document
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
        if request["stage"] == "spec":
            if not data["messages"]:
                return engine.Reply(
                    text="Should the machine latch on START until stopped?", draft=None
                ).model_dump_json()
            said = str([*data["messages"], data["message"]]).lower()
            chosen: dict[str, Any] = data.get("plant") or {}
            plant_id: str | None = chosen.get("id")
            if plant_id is None and "tank" in said:
                plant_id = "tank-fill-drain"
            spec = engine.EXAMPLE
            if plant_id in FIXTURE_CHECKS:
                spec = {**self.pin(spec, plant_id), **FIXTURE_CHECKS[plant_id]}
            if FAIL_FIRST in said:
                spec = {**spec, "assumptions": [f"Scripted model: the {FAIL_FIRST}."]}
            return engine.Reply(text="Review the I/O and sequence.", draft=spec).model_dump_json()
        plant = data["plant"]
        fail = request["stage"] == "generate" and FAIL_FIRST in str(data["spec"]["assumptions"])
        if plant in FIXTURE_BAD:
            path = engine.ROOT / "plants" / plant
            source = (path / (FIXTURE_BAD[plant] if fail else "golden.st")).read_text()
            explanation = "Reference fixture for " + plant
        else:
            source = CONVEYOR.replace(" AND NOT ESTOP", "") if fail else CONVEYOR
            explanation = "START latches the conveyor until emergency stop."
        return engine.Candidate(source=source, explanation=explanation).model_dump_json()

    async def call(
        self,
        org: uuid.UUID,
        user: uuid.UUID,
        payload: str,
        *,
        conversation: uuid.UUID | None = None,
        run: uuid.UUID | None = None,
    ) -> str:
        s = self.kernel.settings
        fake = s.ai_fake and s.env != Environment.PRODUCTION
        provider = "fixture" if fake else s.ai_provider.value
        model = "scripted" if fake else (s.ai_spec_model if conversation else None) or s.ai_model
        key = s.openai_api_key if provider == "openai" else s.anthropic_api_key
        ip, op = s.ai_input_usd_per_million, s.ai_output_usd_per_million
        if conversation and model != s.ai_model:
            ip, op = s.ai_spec_input_usd_per_million, s.ai_spec_output_usd_per_million
        if not model or (not fake and (not key or not key.get_secret_value() or not ip or not op)):
            raise AgentStopError("provider_error")
        limit = 3000 if conversation else 6000
        # The scripted model is charged at the configured prices too (0 unless set).
        maximum = math.ceil((len((engine.PROMPT + payload).encode()) + 4096) * ip + limit * op)
        for attempt in range(3):
            if run is not None and attempt:
                async with self.kernel.session_factory() as db:
                    if await self.runs.runs.cancel_requested(db, run):
                        raise AgentStopError("cancelled")
            try:
                ref = await self.budget.reserve(
                    user=user,
                    org=org,
                    run=run,
                    conversation=conversation,
                    provider=provider,
                    model=model,
                    maximum=maximum,
                )
            except BudgetError as exc:
                raise AgentStopError(str(exc)) from None
            if fake:
                text = await asyncio.to_thread(self.fixture, payload)
                answer = providers.Completion(text, len(payload) // 4, len(text) // 4)
            else:
                try:
                    answer = await providers.complete(
                        provider, key.get_secret_value() if key else "", model, payload, limit
                    )
                except Exception as exc:
                    status = getattr(exc, "status_code", None)
                    if status in (400, 401, 403, 404, 422, 429):
                        await self.budget.settle(ref, 0, 0, 0)
                    if status in (400, 401, 403, 404, 422) or attempt == 2:
                        raise AgentStopError("provider_error") from None
                    await asyncio.sleep(2**attempt)
                    continue
            await self.budget.settle(
                ref,
                answer.inputs,
                answer.outputs,
                math.ceil(answer.inputs * ip + answer.outputs * op),
            )
            return answer.text
        raise AgentStopError("provider_error")

    async def generate(self, run: Run, number: int, feedback: dict[str, Any]) -> tuple[str, str]:
        if run.created_by_user_id is None or run.spec_version_id is None:
            raise AgentStopError("provider_error")
        async with self.kernel.session_factory.begin() as db:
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
                engine.tool(
                    "inject_fault", {"fault_id": fault}, stage="inject_fault", faults=faults
                )
            payload = engine.prompt(
                "generate" if number == 1 else "repair",
                spec=snap.spec,
                plant=run.plant_id,
                scenarios=run.plan["scenarios"],
                feedback=feedback,
            )
            db.add(
                LogEntry(
                    run_id=run.id,
                    entry={
                        "round": number,
                        "suspicious": snap.suspicious,
                        "prompt_version": 1,
                        "prompt_sha256": hashlib.sha256(payload.encode()).hexdigest(),
                    },
                )
            )
        raw = await self.call(run.organization_id, run.created_by_user_id, payload, run=run.id)
        try:
            candidate = engine.Candidate.model_validate_json(raw)
            engine.tool("compile_program", {"source": candidate.source}, stage="compile_program")
        except ValueError:
            raise AgentStopError("provider_error") from None
        engine.tool("run_simulation", {}, stage="run_simulation")
        return candidate.source, candidate.explanation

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
        controller = engine.LoopController(
            self.kernel.settings.ai_round_cap, baseline=self.baseline
        )
        for row in rows[:-1]:
            if row.result is None:
                raise AgentStopError("internal")
            controller.evaluate(row.result)
        rows[-1].result = result
        return controller.evaluate(result)
