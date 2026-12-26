import type {
  BenchmarkComparison,
  BenchmarkSummary,
  BenchmarkSummaryItem,
} from "@aiplc/ts-contracts";

import { PARTS, STAGES } from "./metrics";

type Field = string | number | boolean | null | undefined;

function cell(value: Field) {
  if (typeof value === "boolean") return value ? "True" : "False";
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csv(rows: Field[][]) {
  return rows.map((row) => row.map(cell).join(",")).join("\n") + "\n";
}

/** Keep the order and row granularity of evaluation.report.to_csv. */
export function taskCsv(s: BenchmarkSummary) {
  const rows: Field[][] = [
    [
      "benchmark_id",
      "task_set",
      "provider",
      "model",
      "task",
      "level",
      "verification_method",
      "plant",
      "repeat",
      "stage",
      "visible_passed",
      "visible_reason",
      "visible_failed_checks",
      "fault_scenarios",
      "fault_scenarios_passed",
      "held_out_passed",
      "held_out_reason",
      "held_out_failed_checks",
      "held_out_fault_scenarios",
      "held_out_fault_scenarios_passed",
      "agent_rounds",
      "agent_calls",
      "agent_seconds",
      "limit_reached",
      "input_tokens",
      "output_tokens",
      "cost_usd",
    ],
  ];
  for (const task of s.tasks) {
    for (const repeat of task.results) {
      for (const stage of STAGES) {
        const agent = stage === "structured_text" ? null : repeat.agent;
        const effort = agent ?? repeat.baseline;
        const { visible, held_out } = repeat.stages[stage];
        rows.push([
          s.benchmark_id,
          s.task_set.version,
          s.model.provider,
          s.model.model,
          task.id,
          task.level,
          task.verification_method,
          task.plant,
          repeat.repeat,
          stage,
          ...[visible, held_out].flatMap((p) => [
            p.passed,
            p.reason,
            p.failed_checks.join(" "),
            p.fault_scenarios,
            p.fault_scenarios_passed,
          ]),
          agent?.rounds,
          agent?.calls,
          agent?.seconds,
          agent?.limit_reached,
          effort.input_tokens,
          effort.output_tokens,
          effort.cost_usd,
        ]);
      }
    }
  }
  return csv(rows);
}

export function comparisonCsv(
  left: BenchmarkSummaryItem,
  right: BenchmarkSummaryItem,
  data: BenchmarkComparison,
) {
  const rows: Field[][] = [
    [
      "left_summary_id",
      "left_provider",
      "left_model",
      "right_summary_id",
      "right_provider",
      "right_model",
      "task_set",
      "task_count",
      "scored",
      "seed",
      "draws",
      "scenarios",
      "metric",
      "unit",
      "left",
      "left_low",
      "left_high",
      "right",
      "right_low",
      "right_high",
      "right_minus_left_pp",
      "difference_low_pp",
      "difference_high_pp",
    ],
  ];
  const { task_count, scored, seed, draws } = data.difference;
  for (const part of PARTS) {
    for (const metric of Object.keys(data.difference[part])) {
      rows.push([
        left.id,
        left.provider,
        left.model,
        right.id,
        right.provider,
        right.model,
        left.task_set.version,
        task_count,
        scored,
        seed,
        draws,
        part,
        metric,
        metric.includes("_minus_") ? "pp" : "%",
        ...[data.left, data.right, data.difference].flatMap((group) => {
          const e = group[part][metric];
          return [e.value, e.low, e.high];
        }),
      ]);
    }
  }
  return csv(rows);
}
