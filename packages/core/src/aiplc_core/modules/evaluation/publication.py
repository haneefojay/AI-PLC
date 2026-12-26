"""Rebuild the results chapter or a labelled local preview from stored measurements."""

from __future__ import annotations

from html import escape
from pathlib import Path

from aiplc_agent.engine import ROOT
from aiplc_core.modules.evaluation.analysis import compare, statistics
from aiplc_core.modules.evaluation.report import rate, to_csv
from aiplc_core.modules.evaluation.schemas import Estimate, Rate, Summary

PRIMARY = "repaired_minus_first_answer"


def _interval(e: Estimate) -> str:
    if e.low is None or e.high is None:
        return "—"
    return f"[{e.low:.1f}, {e.high:.1f}]"


def _count(rate: Rate) -> str:
    if not rate.total or rate.rate is None:
        return "— (0/0)"
    return f"{rate.rate:.1%} ({rate.passed}/{rate.total})"


def _label(metric: str) -> str:
    words = metric.replace("_minus_", " minus ").replace("_", " ").capitalize()
    return (
        words.replace("usd", "USD")
        .replace("Structured text", "Structured Text")
        .replace("structured text", "Structured Text")
    )


def _tasks(n: int) -> str:
    return "1 task" if n == 1 else f"{n} tasks"


def _chart(summary: Summary, preview: bool) -> str:
    title = ("PREVIEW · " if preview else "") + "Pass rate on held-out scenarios"
    rows = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="780" height="300" '
        'viewBox="0 0 780 300" role="img" aria-labelledby="title">',
        f'<title id="title">{title}</title>',
        '<rect width="780" height="300" fill="white"/>',
        '<g font-family="sans-serif" fill="#181b1f" font-size="15">',
        f'<text x="20" y="32" font-weight="bold">{title}</text>',
        f'<text x="20" y="57">{escape(summary.model.model or summary.model.provider)}</text>',
    ]
    for tick in (0, 25, 50, 75, 100):
        x = 195 + tick * 4
        rows.extend(
            [
                f'<path d="M{x} 84v196" stroke="#d5dadf"/>',
                f'<text x="{x}" y="78" text-anchor="middle">{tick}%</text>',
            ]
        )
    for index, stage in enumerate(summary.stages):
        y = 101 + index * 48
        width = 400 * (stage.held_out.rate or 0)
        label = _label(stage.stage)
        rows.extend(
            [
                f'<text x="20" y="{y + 16}">{label}</text>',
                f'<rect x="195" y="{y}" width="{width:.2f}" height="20" fill="#465968"/>',
                f'<text x="620" y="{y + 16}">{_count(stage.held_out)}</text>',
            ]
        )
    return "\n".join([*rows, "</g></svg>", ""])


def _section(s: Summary, stem: str) -> list[str]:
    stats = s.statistics or statistics(s)
    data = stats.estimates
    primary = data.held_out[PRIMARY]
    interval = (
        f"95% interval {_interval(primary)}" if primary.low is not None else "interval unavailable"
    )
    lines = [
        f"## {s.model.provider} / {escape(s.model.model or '')}",
        "",
        f"**Held-out change from first answer to repaired** {primary.value:+.1f} percentage points "
        f"({interval}).",
        "",
        f"{s.scored} of {s.planned} repeats scored across {_tasks(data.task_count)}. "
        f"Total spend including exclusions was USD {s.effort.total_cost_usd:.6f}.",
        "",
        f"![Held-out pass rates]({stem}.svg)",
        "",
        "| Stage | Held out | 95% CI (%) | Visible | 95% CI (%) |",
        "|---|---:|---:|---:|---:|",
    ]
    for stage in s.stages:
        lines.append(
            f"| {_label(stage.stage)} | {_count(stage.held_out)} | "
            f"{_interval(data.held_out[stage.stage])} | {_count(stage.visible)} | "
            f"{_interval(data.visible[stage.stage])} |"
        )
    lines.extend(
        [
            "",
            "| Paired change | Held out (pp) | 95% CI | Gained | Lost | Visible (pp) | 95% CI |",
            "|---|---:|---:|---:|---:|---:|---:|",
        ]
    )
    for pair in s.comparisons:
        key = f"{pair.after}_minus_{pair.before}"
        delta, visible = data.held_out[key], data.visible[key]
        lines.append(
            f"| {_label(pair.before)} → {_label(pair.after)} | {delta.value:+.1f} | "
            f"{_interval(delta)} | {len(pair.held_out.gained)} | {len(pair.held_out.lost)} | "
            f"{visible.value:+.1f} | {_interval(visible)} |"
        )
    lines.extend(
        [
            "",
            "Gains and losses count held-out task repeats. Each fault case is one scenario.",
            "",
            "| Stage | Compiled | Held-out fault cases | Visible fault cases |",
            "|---|---:|---:|---:|",
        ]
    )
    for stage in s.stages:
        cases = [getattr(r.stages, stage.stage).held_out for task in s.tasks for r in task.results]
        faults = rate(
            sum(c.fault_scenarios_passed for c in cases), sum(c.fault_scenarios for c in cases)
        )
        lines.append(
            f"| {_label(stage.stage)} | {_count(stage.compiled)} | {_count(faults)} | "
            f"{_count(stage.fault_scenarios)} |"
        )
    lines.extend(
        [
            "",
            "| Per scored repeat | Min | Q1 | Median | Q3 | Max |",
            "|---|---:|---:|---:|---:|---:|",
        ]
    )
    for metric, d in stats.distributions.items():
        lines.append(
            f"| {_label(metric)} | " + " | ".join(f"{v:g}" for v in d.model_dump().values()) + " |"
        )
    lines.extend(["", "### Failures and exclusions", ""])
    for stage in s.stages:
        for part, counts in (
            ("held out", stage.reasons_held_out),
            ("visible", stage.reasons_visible),
        ):
            details = ", ".join(
                f"{n} {reason.replace('_', ' ')}" for reason, n in sorted(counts.items())
            )
            lines.append(f"- {_label(stage.stage)} ({part}) — {details or 'none'}")
    lines.extend(["", f"Dropped repeats ({len(s.dropped)})"])
    if s.dropped:
        lines.append("")
    lines.extend(f"- {r.task} #{r.repeat} — {r.reason}" for r in s.dropped)
    lines.extend(
        ["", f"[Per-task data]({stem}.csv) · [Settings and full results]({stem}.json)", ""]
    )
    return lines


def write_report(left: Summary, right: Summary, folder: Path) -> list[Path]:
    """Keep unpublishable data out of the documentation tree, including standalone figures."""
    if left.benchmark_id == right.benchmark_id:
        raise ValueError("Choose two different benchmark runs.")
    preview = bool(left.not_publishable or right.not_publishable) or any(
        s.model.provider == "fixture" for s in (left, right)
    )
    if not preview and {left.model.provider, right.model.provider} != {"anthropic", "openai"}:
        raise ValueError("The results chapter needs both providers.")
    if not preview and left.repeats < 3:
        raise ValueError("The results chapter requires three or more repeats.")
    if preview and not any(
        folder.resolve().is_relative_to(root.resolve())
        for root in (ROOT / "var", ROOT / "benchmark/results/raw")
    ):
        raise ValueError("Keep previews under var/ or benchmark/results/raw/.")
    comparison = compare(left, right)
    matched = comparison.difference
    label = "Preview only · " if preview else ""
    lines = [f"# {label}Verification loop benchmark", ""]
    if preview:
        reasons = sorted(set(left.not_publishable + right.not_publishable))
        lines.extend(["> **Do not publish.** " + " ".join(reasons), ""])
    lines.extend(
        [
            "The primary comparison uses the same ladder generation before and after the loop. "
            "The validated stage separates simulation feedback from format corrections. "
            "Structured Text uses a separate one-shot answer.",
            "",
            f"Task set {left.task_set.version} (`{left.task_set.sha256}`), {left.repeats} repeats "
            f"per task and configuration, base seed {left.seed}.",
            "",
            "Changes are in percentage points (pp). We estimate 95% confidence intervals "
            "using 10,000 bootstrap samples of whole tasks when at least two tasks have "
            "scores and at least one has repeated scores. A dash marks an unavailable value. "
            "Simulation cannot establish readiness for a real plant.",
            "",
        ]
    )
    files: dict[str, str] = {}
    for s in (left, right):
        stem = f"benchmark-{s.benchmark_id}"
        lines.extend(_section(s, stem))
        files[stem + ".json"] = s.model_dump_json(indent=2) + "\n"
        files[stem + ".csv"] = to_csv(s)
        files[stem + ".svg"] = _chart(s, preview)
    lines.extend(
        [
            "## Matched configurations",
            "",
            f"Second minus first on {matched.scored} matched repeats "
            f"({_tasks(matched.task_count)}).",
            "",
            "| Metric | Held out (pp) | 95% CI | Visible (pp) | 95% CI |",
            "|---|---:|---:|---:|---:|",
        ]
    )
    for name, est in matched.held_out.items():
        visible = matched.visible[name]
        lines.append(
            f"| {_label(name)} | {est.value:+.1f} | {_interval(est)} | "
            f"{visible.value:+.1f} | {_interval(visible)} |"
        )
    files["comparison.json"] = comparison.model_dump_json(indent=2) + "\n"
    files["benchmark-results.md"] = "\n".join(lines) + "\n"
    folder.mkdir(parents=True, exist_ok=True)
    for name, content in files.items():
        (folder / name).write_text(content, encoding="utf-8")
    return [folder / name for name in files]
