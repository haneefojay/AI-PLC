import type {
  BenchmarkRate,
  BenchmarkStage,
  BenchmarkStatistics,
  BenchmarkSummary,
} from "@aiplc/ts-contracts";

import { STAGE_WORDS } from "./words";

export type Estimate = BenchmarkStatistics["estimates"]["held_out"][string];
export type Distribution = BenchmarkStatistics["distributions"][string];
export const PARTS = ["held_out", "visible"] as const;
export const STAGES = Object.keys(STAGE_WORDS) as BenchmarkStage[];
export const PRIMARY = "repaired_minus_first_answer";

export function metricLabel(metric: string) {
  return metric
    .split("_minus_")
    .map((key) => STAGE_WORDS[key as BenchmarkStage]?.name ?? key)
    .join(" − ");
}

export function points(value: number) {
  return `${value > 0 ? "+" : ""}${value.toFixed(1)} pp`;
}

export function interval(e?: Estimate) {
  return e?.low == null || e.high == null
    ? "Unavailable"
    : `[${e.low.toFixed(1)}, ${e.high.toFixed(1)}]`;
}

/** StageSummary stores fractions. Statistics and comparisons already use a 100-point scale. */
export function stageEstimate(rate: BenchmarkRate, estimate?: Estimate): Estimate | undefined {
  if (rate.rate == null) return undefined;
  return estimate ?? { value: rate.rate * 100, low: null, high: null };
}

export function heldOutFaults(summary: BenchmarkSummary, stage: BenchmarkStage): BenchmarkRate {
  let passed = 0,
    total = 0;
  for (const task of summary.tasks) {
    for (const repeat of task.results) {
      const part = repeat.stages[stage].held_out;
      passed += part.fault_scenarios_passed;
      total += part.fault_scenarios;
    }
  }
  return { passed, total, rate: total ? passed / total : null };
}

export const distributions = [
  ["agent_rounds", "Agent rounds", "rounds"],
  ["agent_seconds", "Agent time", "s"],
  ["agent_cost_usd", "Agent cost", "USD"],
  ["baseline_cost_usd", "Baseline cost", "USD"],
] as const;
export const quantiles = ["minimum", "q1", "median", "q3", "maximum"] as const;
