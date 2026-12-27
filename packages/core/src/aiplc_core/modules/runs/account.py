from urllib.parse import quote
from uuid import UUID
from zipfile import ZipFile

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.archive import write_rows
from aiplc_core.kernel.errors import ConflictError

from .internals import InternalValuesStore
from .models import (
    TERMINAL,
    AssertionResultRow,
    ProgramDraft,
    ProgramVersion,
    Run,
    RunInternalValues,
    RunScenario,
    RunTrace,
)
from .traces import TraceStore


async def check(db: AsyncSession, uid: UUID, org: UUID) -> None:
    if await db.scalar(
        select(Run.id)
        .where(
            (Run.organization_id == org) | (Run.created_by_user_id == uid),
            Run.status.not_in(TERMINAL),
        )
        .limit(1)
    ):
        raise ConflictError("Waiting for runs to finish.")


async def export(db: AsyncSession, org: UUID, z: ZipFile) -> list[UUID]:
    await write_rows(
        db,
        z,
        "programs",
        select(
            ProgramVersion.id,
            ProgramVersion.project_id,
            ProgramVersion.version,
            ProgramVersion.label,
            ProgramVersion.origin,
            ProgramVersion.source,
            ProgramVersion.sha256,
            ProgramVersion.source_kind,
            ProgramVersion.ladder_model,
            ProgramVersion.created_at,
        ).where(ProgramVersion.organization_id == org),
    )
    await write_rows(
        db,
        z,
        "drafts",
        select(
            ProgramDraft.project_id,
            ProgramDraft.source,
            ProgramDraft.updated_at,
            ProgramDraft.revision,
        ).where(ProgramDraft.organization_id == org),
    )
    await write_rows(
        db,
        z,
        "runs",
        select(
            Run.id,
            Run.project_id,
            Run.program_id,
            Run.spec_version_id,
            Run.status,
            Run.failure_category,
            Run.plant_id,
            Run.mode,
            Run.verification_level,
            Run.created_at,
            Run.finished_at,
            Run.plan,
            Run.provenance,
            Run.compile_result,
        ).where(Run.organization_id == org),
    )
    ids = list(await db.scalars(select(Run.id).where(Run.organization_id == org)))
    await write_rows(
        db,
        z,
        "scenarios",
        select(
            RunScenario.id,
            RunScenario.run_id,
            RunScenario.scenario_id,
            RunScenario.description,
            RunScenario.outcome,
            RunScenario.trace_sha256,
            RunScenario.duration_ms,
        ).where(RunScenario.organization_id == org),
    )
    await write_rows(
        db,
        z,
        "assertions",
        select(
            AssertionResultRow.run_id,
            AssertionResultRow.run_scenario_id,
            AssertionResultRow.assertion_id,
            AssertionResultRow.text,
            AssertionResultRow.expression,
            AssertionResultRow.status,
            AssertionResultRow.failures,
            AssertionResultRow.checks,
        ).where(AssertionResultRow.run_id.in_(ids)),
    )
    for run, scenario in (
        await db.execute(
            select(RunTrace.run_id, RunTrace.scenario_id).where(RunTrace.organization_id == org)
        )
    ).all():
        trace = await TraceStore().load(db, run, scenario)
        z.writestr(f"traces/{run}/{quote(scenario, safe='')}.json", trace.text)
    for run, scenario in (
        await db.execute(
            select(RunInternalValues.run_id, RunInternalValues.scenario_id).where(
                RunInternalValues.organization_id == org
            )
        )
    ).all():
        z.writestr(
            f"internals/{run}/{quote(scenario, safe='')}.json.gz",
            await InternalValuesStore().load_gzip(db, run, scenario),
        )
    return ids
