"""``benchmark.v1``: published benchmark summaries, for signed-in users, read only."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Request

from aiplc_core.kernel.http.deps import DbDep
from aiplc_core.kernel.http.errors import responses_for
from aiplc_core.modules.evaluation.models import BenchmarkSummary
from aiplc_core.modules.evaluation.schemas import Summary, SummaryDetail, SummaryItem, SummaryList
from aiplc_core.modules.evaluation.service import BenchmarkService
from aiplc_core.modules.identity import CurrentUserDep

router = APIRouter(
    prefix="/v1/benchmark/summaries",
    tags=["benchmark"],
    dependencies=[CurrentUserDep],
    responses=responses_for(401),
)


def get_benchmarks(request: Request) -> BenchmarkService:
    service: BenchmarkService = request.app.state.modules.evaluation
    return service


BenchmarksDep = Annotated[BenchmarkService, Depends(get_benchmarks)]


def _item(row: BenchmarkSummary) -> SummaryItem:
    summary = Summary.model_validate(row.summary)
    return SummaryItem(
        id=row.id,
        published_at=row.published_at,
        task_set=summary.task_set,
        provider=summary.model.provider,
        model=summary.model.model,
        repeats=summary.repeats,
        scored=summary.scored,
        planned=summary.planned,
        descriptive_only=summary.descriptive_only,
        stages=summary.stages,
    )


@router.get("")
async def list_benchmark_summaries(benchmarks: BenchmarksDep, db: DbDep) -> SummaryList:
    """The published summaries, newest first. Empty until a paid run has been published."""
    return SummaryList(items=[_item(row) for row in await benchmarks.published(db)])


@router.get("/{summary_id}", responses=responses_for(401, 404))
async def get_benchmark_summary(
    summary_id: uuid.UUID, benchmarks: BenchmarksDep, db: DbDep
) -> SummaryDetail:
    """One published summary: settings, stages, comparisons, dropped repeats and every task."""
    row = await benchmarks.published_one(db, summary_id)
    return SummaryDetail(
        id=row.id, published_at=row.published_at, summary=Summary.model_validate(row.summary)
    )
