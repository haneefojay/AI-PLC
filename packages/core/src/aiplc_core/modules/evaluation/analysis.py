"""Paired estimates from scored repeats only (benchmark.v1 §9)."""

from __future__ import annotations

import random
from collections import defaultdict
from collections.abc import Sequence
from functools import lru_cache

from aiplc_core.modules.evaluation.schemas import (
    ConfigurationComparison,
    Distribution,
    Estimate,
    Estimates,
    Statistics,
    Summary,
)
from aiplc_core.modules.evaluation.scoring import COMPARED, Stage

DRAWS = 10_000
type Key = tuple[str, int]
type Columns = dict[str, dict[Key, int]]


def percentile(ordered: Sequence[float], fraction: float) -> float:
    """Linear interpolation between adjacent order statistics."""
    pos = fraction * (len(ordered) - 1)
    i = int(pos)
    return ordered[i] + (pos - i) * (ordered[min(i + 1, len(ordered) - 1)] - ordered[i])


def distribution(values: Sequence[float]) -> Distribution:
    ordered = sorted(values)
    return Distribution(
        minimum=ordered[0],
        q1=percentile(ordered, 0.25),
        median=percentile(ordered, 0.5),
        q3=percentile(ordered, 0.75),
        maximum=ordered[-1],
    )


@lru_cache(maxsize=256)
def estimate(clusters: tuple[tuple[int, int], ...], seed: int, draws: int) -> Estimate:
    """One (sum, count) per task. Re-sample entire tasks, including all scored repeats."""
    value = 100 * sum(s for s, _ in clusters) / sum(n for _, n in clusters)
    if not draws or len(clusters) < 2:
        return Estimate(value=value, low=None, high=None)
    rng = random.Random(seed)  # noqa: S311 - reproducible statistical sampling
    samples: list[float] = []
    for _ in range(draws):
        total = count = 0
        for score, n in rng.choices(clusters, k=len(clusters)):
            total += score
            count += n
        samples.append(100 * total / count)
    samples.sort()
    return Estimate(value=value, low=percentile(samples, 0.025), high=percentile(samples, 0.975))


def _columns(summary: Summary) -> Columns:
    cols: Columns = defaultdict(dict)
    for task in summary.tasks:
        for r in task.results:
            key = (task.id, r.repeat)
            stages = r.stages.model_dump()
            for part in ("held_out", "visible"):
                scores = {stage.value: int(stages[stage.value][part]["passed"]) for stage in Stage}
                for name, score in scores.items():
                    cols[f"{part}/{name}"][key] = score
                for before, after in COMPARED:
                    cols[f"{part}/{after.value}_minus_{before.value}"][key] = (
                        scores[after] - scores[before]
                    )
    return cols


def _estimates(cols: Columns, keys: set[Key], seed: int) -> Estimates:
    groups: dict[str, list[Key]] = defaultdict(list)
    for key in sorted(keys):
        groups[key[0]].append(key)
    draws = DRAWS if len(groups) > 1 and any(len(g) > 1 for g in groups.values()) else 0
    result = Estimates(
        task_count=len(groups), scored=len(keys), seed=seed, draws=draws, held_out={}, visible={}
    )
    if keys:
        for label, values in cols.items():
            part, metric = label.split("/")
            dest = result.held_out if part == "held_out" else result.visible
            clusters = tuple(
                (sum(values[k] for k in group), len(group)) for group in groups.values()
            )
            dest[metric] = estimate(clusters, seed, draws)
    return result


def statistics(summary: Summary) -> Statistics:
    rows = [r for task in summary.tasks for r in task.results]
    cols = _columns(summary)
    keys = set(cols.get("held_out/repaired", {}))
    return Statistics(
        estimates=_estimates(cols, keys, summary.seed),
        distributions={
            "agent_rounds": distribution([r.agent.rounds for r in rows]),
            "agent_seconds": distribution([r.agent.seconds for r in rows]),
            "agent_cost_usd": distribution([r.agent.cost_usd for r in rows]),
            "baseline_cost_usd": distribution([r.baseline.cost_usd for r in rows]),
        }
        if rows
        else {},
    )


def compare(left: Summary, right: Summary) -> ConfigurationComparison:
    """Match scored cells before calculating rates and paired differences."""

    def settings(s: Summary) -> dict[str, object]:
        return s.model.model_dump(
            exclude={"provider", "model", "input_usd_per_million", "output_usd_per_million"}
        )

    if (
        left.task_set != right.task_set
        or left.environment is None
        or left.environment != right.environment
        or left.seed != right.seed
        or left.repeats != right.repeats
        or settings(left) != settings(right)
    ):
        raise ValueError(
            "The task set, environment, seeds, repeats, prompts and limits must match."
        )
    a, b = _columns(left), _columns(right)
    common = set(a.get("held_out/repaired", {})).intersection(b.get("held_out/repaired", {}))
    if not common:
        raise ValueError("No scored repeats in common.")
    diff = {name: {k: b[name][k] - values[k] for k in common} for name, values in a.items()}
    return ConfigurationComparison(
        left=_estimates(a, common, left.seed),
        right=_estimates(b, common, left.seed),
        difference=_estimates(diff, common, left.seed),
    )
