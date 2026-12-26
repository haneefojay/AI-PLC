"""``benchmark.v1``: the published summary, which is also the shape of the JSON export."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

StageName = Literal["first_answer", "validated", "repaired", "structured_text"]
ReasonName = Literal["refused_format", "compile_error", "safety_rule", "failed_check"]


class Part(BaseModel):
    """A stage's program on the visible scenarios, or on the held-out one."""

    passed: bool
    reason: ReasonName | None = Field(description="Why it failed; null when it passed.")
    failed_checks: list[str]
    fault_scenarios: int
    fault_scenarios_passed: int


class StageOutcome(BaseModel):
    visible: Part
    held_out: Part


class StageOutcomes(BaseModel):
    first_answer: StageOutcome
    validated: StageOutcome
    repaired: StageOutcome
    structured_text: StageOutcome


class AgentEffort(BaseModel):
    rounds: int
    calls: int = Field(description="Answers asked for: every round and every corrected ladder.")
    input_tokens: int
    output_tokens: int
    cost_usd: float = Field(description="An unsettled charge counts in full.")
    seconds: float = Field(description="Wall-clock time of the run, with simulation.")
    limit_reached: bool = Field(
        description="The run reached its time limit; its best completed round was scored."
    )


class BaselineEffort(BaseModel):
    input_tokens: int
    output_tokens: int
    cost_usd: float


class RepeatResult(BaseModel):
    repeat: int
    stages: StageOutcomes
    agent: AgentEffort
    baseline: BaselineEffort


class TaskResult(BaseModel):
    id: str
    title: str
    level: int = Field(ge=1, le=3)
    plant: str
    verification_method: Literal["specification", "composed_plant", "reference_plant"] = (
        "reference_plant"
    )
    results: list[RepeatResult] = Field(
        description="The scored repeats; dropped ones are not here."
    )


class Rate(BaseModel):
    """A percentage never stands alone: ``passed`` of ``total`` task repeats."""

    passed: int
    total: int
    rate: float | None = Field(description="0 to 1; null when nothing was counted.")


class StageSummary(BaseModel):
    stage: StageName
    held_out: Rate = Field(description="The headline.")
    visible: Rate
    compiled: Rate
    fault_scenarios: Rate = Field(description="Visible scenarios with a fault.")
    reasons_visible: dict[ReasonName, int]
    reasons_held_out: dict[ReasonName, int]


class Changed(BaseModel):
    """Task repeats (``task#repeat``) that pass in only one of two stages."""

    gained: list[str]
    lost: list[str]


class Comparison(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    before: StageName
    after: StageName
    held_out: Changed
    visible: Changed


class Dropped(BaseModel):
    task: str
    repeat: int
    reason: str = Field(description="The fault that stayed after the retries; not the model's.")


class TaskSetInfo(BaseModel):
    version: str
    sha256: str
    tasks: int


class ModelInfo(BaseModel):
    provider: str
    model: str
    input_usd_per_million: Decimal
    output_usd_per_million: Decimal
    max_output_tokens: int
    timeout_seconds: float
    round_cap: int
    ladder_retries: int
    prompt_version: int
    prompt_sha256: str
    st_prompt_version: int
    st_prompt_sha256: str


class Environment(BaseModel):
    simulator_version: str
    sandbox_image: str
    runtime_image: str
    runtime_version: str
    compiler: str


class Effort(BaseModel):
    """Totals over the scored repeats, and the average rounds and time of an agent run."""

    mean_rounds: float | None
    mean_seconds: float | None
    agent_calls: int
    agent_tokens: int
    agent_cost_usd: float
    baseline_tokens: int
    baseline_cost_usd: float
    total_cost_usd: float = Field(description="Every charge of the benchmark, dropped ones too.")


class Estimate(BaseModel):
    """Rates and paired differences in percentage points, with a 95% interval."""

    value: float
    low: float | None
    high: float | None


class Distribution(BaseModel):
    minimum: float
    q1: float
    median: float
    q3: float
    maximum: float


class Estimates(BaseModel):
    task_count: int
    scored: int
    seed: int
    draws: int
    held_out: dict[str, Estimate]
    visible: dict[str, Estimate]


class Statistics(BaseModel):
    estimates: Estimates
    distributions: dict[str, Distribution]


class ConfigurationComparison(BaseModel):
    """Matched outcomes only. Deltas are right minus left in percentage points."""

    left: Estimates
    right: Estimates
    difference: Estimates


class Summary(BaseModel):
    version: Literal[1] = 1
    benchmark_id: uuid.UUID
    task_set: TaskSetInfo
    model: ModelInfo
    environment: Environment | None
    seed: int
    repeats: int
    scored: int = Field(description="Task repeats that were scored.")
    planned: int = Field(description="Tasks times repeats.")
    descriptive_only: bool = Field(
        description="True with one repeat: the numbers describe this run and prove no difference."
    )
    not_publishable: list[str] = Field(description="Why this cannot be published; empty if it can.")
    started_at: datetime
    finished_at: datetime | None
    stages: list[StageSummary]
    comparisons: list[Comparison]
    effort: Effort
    dropped: list[Dropped]
    tasks: list[TaskResult]
    statistics: Statistics | None = None


class SummaryDetail(BaseModel):
    """``GET /v1/benchmark/summaries/{summary_id}``."""

    id: uuid.UUID
    published_at: datetime
    summary: Summary


class SummaryItem(BaseModel):
    id: uuid.UUID
    published_at: datetime
    task_set: TaskSetInfo
    provider: str
    model: str
    repeats: int
    scored: int
    planned: int
    descriptive_only: bool
    stages: list[StageSummary]


class SummaryList(BaseModel):
    items: list[SummaryItem]
