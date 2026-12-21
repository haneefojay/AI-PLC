import type { RunReport } from "@aiplc/ts-contracts";

import type { LiveRun } from "./live-run";

/** One assertion's result over a run's scenarios (design spec §13.3, §13.6). */
export interface AssertionSummary {
  passedIn: string[];
  failedIn: string[];
  checks: number;
  /** Per scenario: its failure windows (empty when it passed). */
  byScenario: Map<string, { status: "passed" | "failed"; failures: FailureWindow[] }>;
}

export interface FailureWindow {
  start_ms: number;
  end_ms: number;
  message: string;
}

export type AssertionResults = ReadonlyMap<string, AssertionSummary>;

function add(
  results: Map<string, AssertionSummary>,
  scenario: string,
  a: { id: string; status: "passed" | "failed"; checks: number; failures: FailureWindow[] },
) {
  const summary = results.get(a.id) ?? {
    passedIn: [],
    failedIn: [],
    checks: 0,
    byScenario: new Map(),
  };
  (a.status === "failed" ? summary.failedIn : summary.passedIn).push(scenario);
  summary.checks += a.checks;
  summary.byScenario.set(scenario, { status: a.status, failures: a.failures });
  results.set(a.id, summary);
}

/** From the stored report: the authority once a run has finished. */
export function resultsFromReport(report: RunReport): AssertionResults {
  const results = new Map<string, AssertionSummary>();
  for (const scenario of report.scenarios) {
    for (const assertion of scenario.assertions) add(results, scenario.id, assertion);
  }
  return results;
}

/** From live `assertion_result` events, while a run is in progress. */
export function resultsFromLive(live: LiveRun): AssertionResults {
  const results = new Map<string, AssertionSummary>();
  for (const event of live.assertions.values()) add(results, event.scenario, event);
  return results;
}

/** "Passed in 3 of 3", "Failed in 1 of 3", "Pending", "Not run". */
export function resultWords(
  summary: AssertionSummary | undefined,
  scenariosTotal: number,
  live: boolean,
): { status: "passed" | "failed" | "pending" | "not_run"; words: string } {
  if (!summary)
    return live ? { status: "pending", words: "Pending" } : { status: "not_run", words: "Not run" };
  const judged = summary.passedIn.length + summary.failedIn.length;
  const total = Math.max(scenariosTotal, judged);
  if (summary.failedIn.length) {
    return { status: "failed", words: `Failed in ${summary.failedIn.length} of ${total}` };
  }
  return { status: "passed", words: `Passed in ${summary.passedIn.length} of ${total}` };
}
