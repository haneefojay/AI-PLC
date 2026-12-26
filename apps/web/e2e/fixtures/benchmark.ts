import type {
  BenchmarkPart,
  BenchmarkRate,
  BenchmarkStage,
  BenchmarkSummary,
  BenchmarkSummaryDetail,
} from "@aiplc/ts-contracts";

/**
 * Invented numbers for tests only: they show that the page repeats what the API says. They are not
 * a benchmark result and are never shown in the product.
 */
const part = (
  passed: boolean,
  reason: BenchmarkPart["reason"] = "failed_check",
): BenchmarkPart => ({
  passed,
  reason: passed ? null : reason,
  failed_checks: passed || reason !== "failed_check" ? [] : ["A2"],
  fault_scenarios: 1,
  fault_scenarios_passed: passed ? 1 : 0,
});
const rate = (passed: number, total: number): BenchmarkRate => ({
  passed,
  total,
  rate: total ? passed / total : null,
});
const stage = (
  name: BenchmarkStage,
  heldOut: number,
  visible: number,
): BenchmarkSummary["stages"][number] => ({
  stage: name,
  held_out: rate(heldOut, 9),
  visible: rate(visible, 9),
  compiled: rate(8, 9),
  fault_scenarios: rate(visible, 12),
  reasons_visible: { failed_check: 9 - visible },
  reasons_held_out: { failed_check: 8 - heldOut, compile_error: 1 },
});
const outcome = (heldOut: boolean, visible: boolean) => ({
  held_out: part(heldOut),
  visible: part(visible),
});
const agent = {
  rounds: 2,
  calls: 3,
  input_tokens: 9000,
  output_tokens: 3000,
  cost_usd: 0.07,
  seconds: 312,
  limit_reached: false,
};
const none = { gained: [], lost: [] };

export const BENCHMARK: BenchmarkSummary = {
  version: 1,
  benchmark_id: "0b000000-0000-4000-8000-000000000001",
  task_set: { version: "v1", sha256: `sha256:${"ab".repeat(32)}`, tasks: 10 },
  model: {
    provider: "example-provider",
    model: "example-model",
    input_usd_per_million: "3.00",
    output_usd_per_million: "15.00",
    max_output_tokens: 8000,
    timeout_seconds: 120,
    round_cap: 5,
    ladder_retries: 3,
    prompt_version: 1,
    prompt_sha256: "cd".repeat(32),
    st_prompt_version: 1,
    st_prompt_sha256: "ef".repeat(32),
  },
  environment: {
    simulator_version: "0.1.0",
    sandbox_image: "aiplc/sandbox:0.6.0",
    runtime_image: "openplc",
    runtime_version: "v4.1.9",
    compiler: "strucpp 1.0.0",
  },
  seed: 0,
  repeats: 1,
  scored: 9,
  planned: 10,
  descriptive_only: true,
  not_publishable: [],
  started_at: "2026-12-20T08:00:00Z",
  finished_at: "2026-12-20T10:00:00Z",
  stages: [
    stage("first_answer", 3, 4),
    stage("validated", 4, 4),
    stage("repaired", 7, 8),
    stage("structured_text", 2, 3),
  ],
  comparisons: [
    {
      before: "validated",
      after: "repaired",
      held_out: { gained: ["motor-latch#1", "tank-cycle#1"], lost: ["tank-fill-once#1"] },
      visible: none,
    },
    { before: "structured_text", after: "repaired", held_out: none, visible: none },
  ],
  effort: {
    mean_rounds: 2.2,
    mean_seconds: 312,
    agent_calls: 27,
    agent_tokens: 108000,
    agent_cost_usd: 0.63,
    baseline_tokens: 40000,
    baseline_cost_usd: 0.21,
    total_cost_usd: 0.95,
  },
  dropped: [{ task: "wastewater-full-cycle", repeat: 1, reason: "budget_exhausted" }],
  tasks: [
    {
      id: "motor-latch",
      title: "Start and stop a motor",
      level: 1,
      verification_method: "reference_plant",
      plant: "motor-start-stop",
      results: [
        {
          repeat: 1,
          stages: {
            first_answer: outcome(false, true),
            validated: outcome(false, true),
            repaired: outcome(true, true),
            structured_text: {
              held_out: part(false, "compile_error"),
              visible: part(false, "compile_error"),
            },
          },
          agent,
          baseline: { input_tokens: 3000, output_tokens: 1000, cost_usd: 0.02 },
        },
      ],
    },
    {
      id: "wastewater-full-cycle",
      title: "Full automatic treatment cycle",
      level: 3,
      verification_method: "reference_plant",
      plant: "wastewater-sbr",
      results: [],
    },
  ],
};

export const BENCHMARK_ID = "0b000000-0000-4000-8000-0000000000aa";

export const BENCHMARK_DETAIL: BenchmarkSummaryDetail = {
  id: BENCHMARK_ID,
  published_at: "2026-12-20T12:00:00Z",
  summary: BENCHMARK,
};
