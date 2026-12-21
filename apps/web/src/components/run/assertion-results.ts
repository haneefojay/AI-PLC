import type { RunReport } from "@aiplc/ts-contracts";

import type { LiveRun } from "./live-run";

/** What a judged assertion shows in one scenario. */
export type JudgedStatus = "passed" | "failed" | "not_triggered";
export type ResultStatus = JudgedStatus | "pending" | "not_run";

export const NOT_TRIGGERED_DETAIL = "The rule's trigger never happened, so it was not exercised.";

/** A pass with 0 checks shows nothing about the program, so it is never displayed as a pass. */
export function judgedStatus(a: { status: "passed" | "failed"; checks: number }): JudgedStatus {
  if (a.status === "failed") return "failed";
  return a.checks === 0 ? "not_triggered" : "passed";
}

/** One assertion's result over a run's scenarios (design spec §13.3, §13.6). */
export interface AssertionSummary {
  passedIn: string[];
  failedIn: string[];
  /** Judged with 0 checks: the trigger never happened, so nothing was shown (design spec §11). */
  notTriggeredIn: string[];
  checks: number;
  /** Per scenario: its result and failure windows (empty unless it failed). */
  byScenario: Map<string, { status: JudgedStatus; failures: FailureWindow[] }>;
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
  const summary: AssertionSummary = results.get(a.id) ?? {
    passedIn: [],
    failedIn: [],
    notTriggeredIn: [],
    checks: 0,
    byScenario: new Map(),
  };
  const status = judgedStatus(a);
  if (status === "failed") summary.failedIn.push(scenario);
  else if (status === "passed") summary.passedIn.push(scenario);
  else summary.notTriggeredIn.push(scenario);
  summary.checks += a.checks;
  summary.byScenario.set(scenario, { status, failures: a.failures });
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

/** "Passed in 3 of 3", "Failed in 1 of 3", "Not triggered", "Pending", "Not run". */
export function resultWords(
  summary: AssertionSummary | undefined,
  scenariosTotal: number,
  live: boolean,
): { status: ResultStatus; words: string } {
  if (!summary)
    return live ? { status: "pending", words: "Pending" } : { status: "not_run", words: "Not run" };
  const judged = summary.byScenario.size;
  const total = Math.max(scenariosTotal, judged);
  if (summary.failedIn.length) {
    return { status: "failed", words: `Failed in ${summary.failedIn.length} of ${total}` };
  }
  if (!summary.passedIn.length) return { status: "not_triggered", words: "Not triggered" };
  return { status: "passed", words: `Passed in ${summary.passedIn.length} of ${total}` };
}

/** The faults a run really injected: a scenario that was not run covered nothing. */
export function faultsCovered(report: RunReport): string[] {
  const run = report.scenarios.filter((s) => s.outcome !== "not_run");
  return [...new Set(run.flatMap((s) => s.faults))];
}
