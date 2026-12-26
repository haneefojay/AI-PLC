"""Decide what an export says about a program, and write the files (docs/specs/export.md)."""

from __future__ import annotations

import asyncio
import re
import unicodedata
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal

from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import ConflictError
from aiplc_core.modules.agent import AgentService
from aiplc_core.modules.exports.meanings import io_meanings
from aiplc_core.modules.exports.schemas import (
    ExportFormat,
    ExportFormatOut,
    ExportReason,
    ExportVerification,
    ProgramExports,
)
from aiplc_core.modules.plants import PlantsModule
from aiplc_core.modules.projects import ProjectsModule
from aiplc_core.modules.runs import DRAFT_LABEL, OWN_PLANT, ProgramVersion, Run, RunsModule
from aiplc_ladder.export import (
    ExportHeader,
    ExportRefusedError,
    IoMeaning,
    PlcopenXmlExporter,
    StExporter,
    read_program,
)
from aiplc_simulator.errors import SimulatorError
from aiplc_simulator.loader import PlantDefinitionError, load_plant_document

#: A program can be refused for thousands of reasons; the first ones are enough to act on.
MAX_REASONS = 20
MAX_NAME = 60
EXTENSIONS = {ExportFormat.ST: "st", ExportFormat.PLCOPEN_XML: "plcopen.xml"}
MEDIA_TYPES = {
    ExportFormat.ST: "text/plain; charset=utf-8",
    ExportFormat.PLCOPEN_XML: "application/xml",
}
#: The words of the verification report, so a file and the page never name a level differently.
LEVELS = {
    "reference_plant": "reference plant, level 3",
    "composed_plant": "composed plant, level 2 (the AI may misunderstand both program and plant)",
    "specification": "scripted inputs, level 1",
    "benchmark_task": "benchmark task, simulated plant",
}
NOT_VERIFIED = "NOT VERIFIED. No run of this version has finished with a result."
NO_XML = "This program cannot be exported as PLCopen XML."


@dataclass(frozen=True)
class ExportFile:
    filename: str
    media_type: str
    content: bytes


@dataclass(frozen=True)
class _Verdict:
    out: ExportVerification
    run: Run | None


@dataclass(frozen=True)
class _Subject:
    program: ProgramVersion
    project_name: str
    verdict: _Verdict


def file_name(project_name: str, version: int, extension: str) -> str:
    """``Tank line`` version 3 as ``tank-line-v3.st``: only ``a-z``, ``0-9``, ``-`` and ``.``."""
    plain = unicodedata.normalize("NFKD", project_name).encode("ascii", "ignore").decode().lower()
    stem = re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:MAX_NAME].strip("-") or "program"
    return f"{stem}-v{version}.{extension}"


def _moment(value: datetime) -> str:
    return value.astimezone(UTC).strftime("%Y-%m-%d %H:%M UTC")


def _author(program: ProgramVersion) -> str:
    if program.scripted:
        return "The scripted model, a development stand-in that is not an AI model"
    if program.scripted is None:
        return "AI agent. Model not recorded"
    return "AI agent" if program.origin == "agent" else "A user of the project"


def _not_triggered(report: dict[str, Any]) -> str:
    """Requirements that no scenario exercised. They are said beside a pass, never hidden."""
    seen: dict[str, bool] = {}
    for scenario in report["scenarios"]:
        for result in scenario["assertions"]:
            exercised = result["status"] in ("passed", "failed")
            seen[result["id"]] = seen.get(result["id"], False) or exercised
    ids = [key for key, exercised in seen.items() if not exercised]
    if not ids:
        return ""
    verb = "was" if len(ids) == 1 else "were"
    return f" Not exercised: {', '.join(ids)} {verb} never triggered."


def _counted(number: int, one: str) -> str:
    return f"{number} {one}" if number == 1 else f"{number} {one}s"


class ExportService:
    def __init__(
        self,
        projects: ProjectsModule,
        plants: PlantsModule,
        runs: RunsModule,
        agent: AgentService,
    ) -> None:
        self._projects = projects.projects
        self._plants = plants.registry
        self._runs = runs
        self._agent = agent

    # --- requests -----------------------------------------------------------------------------

    async def describe(
        self, db: AsyncSession, organization_id: uuid.UUID, program_id: uuid.UUID
    ) -> ProgramExports:
        """The verification status and the formats, for a client to show before a download."""
        subject = await self._subject(db, organization_id, program_id)
        program = subject.program
        reasons = await asyncio.to_thread(self._refusals, program.source)
        return ProgramExports(
            program_id=program.id,
            version=program.version,
            written_as=_written_as(program),
            scripted=program.scripted,
            draft_label=DRAFT_LABEL,
            verification=subject.verdict.out,
            formats=[
                ExportFormatOut(
                    format=kind,
                    filename=file_name(subject.project_name, program.version, EXTENSIONS[kind]),
                    available=not found,
                    reasons=found,
                )
                for kind, found in ((ExportFormat.ST, []), (ExportFormat.PLCOPEN_XML, reasons))
            ],
        )

    async def export(
        self,
        db: AsyncSession,
        organization_id: uuid.UUID,
        program_id: uuid.UUID,
        kind: ExportFormat,
    ) -> ExportFile:
        subject = await self._subject(db, organization_id, program_id)
        content = await asyncio.to_thread(self._write, subject, kind)
        return ExportFile(
            filename=file_name(subject.project_name, subject.program.version, EXTENSIONS[kind]),
            media_type=MEDIA_TYPES[kind],
            content=content,
        )

    # --- files --------------------------------------------------------------------------------

    def _write(self, subject: _Subject, kind: ExportFormat) -> bytes:
        program, header = subject.program, self._header(subject)
        if kind is ExportFormat.ST:
            return StExporter().export(program.source, header)
        try:
            return PlcopenXmlExporter().export(
                program.source,
                header,
                saved_at=program.created_at,
                io=self._meanings(subject.verdict.run),
            )
        except ExportRefusedError as refused:
            raise ConflictError(
                NO_XML, details=[reason.model_dump() for reason in _reasons(refused)]
            ) from None

    @staticmethod
    def _refusals(source: str) -> list[ExportReason]:
        try:
            read_program(source)
        except ExportRefusedError as refused:
            return _reasons(refused)
        return []

    def _meanings(self, run: Run | None) -> dict[str, IoMeaning]:
        """From the exact plant version of the run, or nothing: never from a changed plant."""
        if run is None:
            return {}
        try:
            if run.verification_level in OWN_PLANT:
                return io_meanings(load_plant_document(run.plan["bench"]).spec)
            plant = self._plants.get(run.plant_id)
        except (SimulatorError, PlantDefinitionError):
            return {}
        return io_meanings(plant.spec) if plant.version == run.plant_version else {}

    def _header(self, subject: _Subject) -> ExportHeader:
        program, verdict = subject.program, subject.verdict
        saved = f"Version {program.version}, saved {_moment(program.created_at)}"
        facts = [
            ("Program", f"{saved}, label: {program.label}" if program.label else saved),
            ("Source SHA-256", program.sha256),
            ("Written by", _author(program)),
        ]
        if verdict.run is not None:
            facts += self._run_facts(verdict.run)
        return ExportHeader(
            title=f"{subject.project_name}, version {program.version}",
            draft_label=DRAFT_LABEL,
            summary=verdict.out.summary,
            result=verdict.out.status,
            written_as=_written_as(program),
            facts=tuple(facts),
        )

    @staticmethod
    def _run_facts(run: Run) -> list[tuple[str, str]]:
        found: dict[str, Any] = run.provenance or {}
        compiler: dict[str, Any] = found.get("compiler") or {}
        runtime: dict[str, Any] = found.get("runtime") or {}
        finished = f", finished {_moment(run.finished_at)}" if run.finished_at else ""
        lines = [
            ("Run", f"{run.id}{finished}"),
            ("Tested on", f"{run.plan['plant_name']} ({run.plant_id}), {run.plant_version}"),
            ("Level", LEVELS.get(run.verification_level, run.verification_level)),
        ]
        if compiler:
            lines.append(("Compiler", f"{compiler.get('name')} {compiler.get('version')}"))
        if runtime:
            lines.append(("Runtime", f"OpenPLC Runtime {runtime.get('version')}"))
        if found.get("simulator_version"):
            lines.append(("Simulator", f"{found['simulator_version']}, seed {run.seed}"))
        if found.get("worker_version"):
            lines.append(("Worker", str(found["worker_version"])))
        return lines

    # --- the verdict --------------------------------------------------------------------------

    async def _subject(
        self, db: AsyncSession, organization_id: uuid.UUID, program_id: uuid.UUID
    ) -> _Subject:
        program = await self._runs.programs.get(db, organization_id, program_id)
        project = await self._projects.get(db, organization_id, program.project_id)
        return _Subject(program, project.name, await self._verdict(db, program))

    async def _verdict(self, db: AsyncSession, program: ProgramVersion) -> _Verdict:
        organization_id = program.organization_id
        run = await self._runs.runs.latest_verdict(db, organization_id, program.id)
        if run is not None:
            return _Verdict(self._from_report(run, await self._runs.reports.build(db, run)), run)
        attempt = await self._agent.failed_round(db, program.id)
        if attempt is None:
            return _Verdict(ExportVerification(status="not_verified", summary=NOT_VERIFIED), None)
        run_id, record = attempt
        run = await self._runs.runs.get(db, organization_id, run_id)
        return _Verdict(self._from_round(run, record.number, record.result or {}), run)

    @staticmethod
    def _out(
        run: Run, status: Literal["passed", "failed"], summary: str, **counts: int
    ) -> ExportVerification:
        return ExportVerification(
            status=status,
            summary=summary,
            run_id=run.id,
            verification_level=run.verification_level,
            plant_name=run.plan["plant_name"],
            scenarios_total=run.scenarios_total,
            finished_at=run.finished_at,
            **counts,
        )

    def _from_report(self, run: Run, report: dict[str, Any]) -> ExportVerification:
        plant, counts = run.plan["plant_name"], report["summary"]
        passed, total = counts["scenarios_passed"], counts["scenarios_total"]
        failed = counts["assertions_failed"]
        numbers = {"scenarios_passed": passed, "assertions_failed": failed}
        if run.status == "passed":
            summary = (
                f"PASSED. {passed} of {_counted(total, 'scenario')} passed on the simulated plant "
                f"{plant}."
                f"{_not_triggered(report)}"
            )
            return self._out(run, "passed", summary, **numbers)
        if not report["compile"]["ok"]:
            summary = "FAILED. The program does not compile, so nothing was tested."
        else:
            summary = (
                f"FAILED. {passed} of {_counted(total, 'scenario')} passed on the simulated plant "
                f"{plant}, with {_counted(failed, 'failed check')}."
            )
        return self._out(run, "failed", summary, **numbers)

    def _from_round(self, run: Run, number: int, result: dict[str, Any]) -> ExportVerification:
        """An attempt of the agent that its run did not keep."""
        start = f"FAILED. This is attempt {number} of an agent run, which did not keep it."
        failures: list[dict[str, Any]] = result["failures"]
        if not result["compile"]["ok"]:
            return self._out(run, "failed", f"{start} It does not compile.")
        return self._out(
            run,
            "failed",
            f"{start} It had {_counted(len(failures), 'failed check')} on the simulated plant "
            f"{run.plan['plant_name']}.",
            scenarios_passed=run.scenarios_total - len({f["scenario"] for f in failures}),
            assertions_failed=len(failures),
        )


def _written_as(program: ProgramVersion) -> Literal["st", "ladder"]:
    return "ladder" if program.source_kind == "ladder" else "st"


def _reasons(refused: ExportRefusedError) -> list[ExportReason]:
    return [
        ExportReason(code=refusal.code, message=refusal.message, line=refusal.line)
        for refusal in refused.refusals[:MAX_REASONS]
    ]
