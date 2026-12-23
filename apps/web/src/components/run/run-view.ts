import type { Run, RunReport, Usage } from "@aiplc/ts-contracts";

import { isTerminal } from "@/lib/api/runs";
import { formatTime } from "@/lib/time";

import type { LiveRun } from "./live-run";

/**
 * The run as the screen shows it while live: the stored run, with the live stream's newer stage
 * and progress. Presentation only; once finished, the stored run (re-read on completion) wins.
 */
export function mergeLive(run: Run, live: LiveRun): Run {
  if (isTerminal(run.status)) return run;
  // A stored run can still describe the previous round when the stream has moved on.
  const inRound = live.round !== null;
  const done = live.scenarios.filter((s) => s.state === "passed" || s.state === "failed").length;
  return {
    ...run,
    status: live.status ?? run.status,
    failure_category: live.completed ? live.failureCategory : run.failure_category,
    scenarios_done: inRound ? done : Math.max(run.scenarios_done, done),
    scenarios_total: run.scenarios_total || live.scenarios[0]?.total || 0,
    current_scenario:
      live.scenarios.find((s) => s.state === "running")?.id ??
      (inRound ? null : run.current_scenario),
  };
}

export function runProgramLabel(
  run: Run,
  versionOf: (programId: string) => number | undefined,
  format: "title" | "history",
): string {
  if (!run.program_id)
    return isTerminal(run.status) ? "No program was generated" : "Waiting for a program";
  const version = versionOf(run.program_id);
  if (format === "history") return version ? `v${version}` : "Program";
  return `Run of ${version ? `v${version}` : "the program"}`;
}

export function manualPlantId(
  chosen: string | null,
  latest: Run | null,
  plants: readonly { id: string }[] | undefined,
): string | null {
  const candidate = chosen ?? latest?.plant_id;
  return plants?.find((plant) => plant.id === candidate)?.id ?? null;
}

/** A plant with real process times: for manual runs only, never for a spec or the agent (runs.md §12). */
export function hasRealTimes(
  id: string | null | undefined,
  plants: readonly { id: string; rig_time_of: string | null }[] | undefined,
): boolean {
  return plants?.some((plant) => plant.id === id && plant.rig_time_of !== null) ?? false;
}

/** `about 42 min left`, from the API's estimate and the seconds since it was read (§13.2). */
export function timeLeftWords(estimate: number, sinceRead: number): string {
  const minutes = Math.ceil(Math.max(0, estimate - sinceRead) / 60);
  return minutes > 1 ? `about ${minutes} min left` : "about 1 min left";
}

/** Why Run cannot be pressed (design spec §13.2), in the order the engineer can act on them. */
export function runDisabledReason(input: {
  online: boolean;
  plantId: string | null;
  emailVerified: boolean;
  usage: Usage | undefined;
  sourceEmpty: boolean;
  draftReady: boolean;
  refused: string | null;
  /** The chosen plant has real process times, so the run has a limit of its own. */
  long?: boolean;
  /** The edited ladder has problems, so it cannot become a version. */
  ladderFaults?: boolean;
}): string | null {
  if (!input.online) return "Offline";
  if (!input.plantId) return "Choose a plant";
  if (!input.emailVerified) return "Verify your email to start runs";
  const runs = input.usage?.runs;
  if (runs && runs.remaining_today <= 0) {
    return `Daily limit reached · next run at ${formatTime(runs.resets_at)}`;
  }
  if (runs && input.long && runs.long_active >= runs.long_concurrent_limit)
    return "A long run is already active";
  if (runs && !input.long && runs.active >= runs.concurrent_limit) return "A run is already active";
  if (!input.draftReady) return "Loading the program…";
  if (input.sourceEmpty) return "Write a program first";
  if (input.ladderFaults) return "Fix the ladder's problems first";
  return input.refused;
}

/** Polite stage announcements (design spec §13.12). */
export function politeAnnouncement(run: Run): string {
  switch (run.status) {
    case "queued":
      return run.queue_position ? `Run queued, position ${run.queue_position}` : "Run queued";
    case "compiling":
      return "Compiling";
    case "simulating": {
      const n = Math.min(run.scenarios_done + 1, run.scenarios_total || 1);
      return `Simulating scenario ${n} of ${run.scenarios_total}${run.current_scenario ? `: ${run.current_scenario}` : ""}`;
    }
    case "evaluating":
      return "Evaluating";
    case "passed":
      return `Run passed: ${run.scenarios_total} of ${run.scenarios_total} scenarios`;
    case "cancelled":
      return "Run cancelled";
    case "timed_out":
      return "Run timed out";
    case "error":
      return "Could not verify: the run ended with an error";
    case "failed":
      return run.failure_category === "compile_error"
        ? "Run failed: the program did not compile"
        : "Run failed";
  }
}

/** Said once, assertively, when a verification fails (design spec §13.12). */
export function failureAnnouncement(report: RunReport): string | null {
  if (report.status !== "failed") return null;
  if (report.failure_category === "compile_error") return "Run failed: the program did not compile";
  for (const scenario of report.scenarios) {
    const failed = scenario.assertions.find((a) => a.status === "failed");
    if (failed) return `Run failed: ${failed.id}, ${failed.text}, in ${scenario.id}`;
  }
  return "Run failed";
}

/** The scenario the dock opens on: the one running, else the first that failed, else the first. */
export function defaultScenario(
  scenarios: readonly string[],
  live: LiveRun,
  report: RunReport | undefined,
): string | null {
  const running = live.scenarios.find((s) => s.state === "running");
  if (running && !report) return running.id;
  const failed = report?.scenarios.find((s) => s.outcome === "failed");
  if (failed) return failed.id;
  return scenarios[0] ?? null;
}

/** The status bar's run state (design spec §13.11): "Simulating 2 of 3", "Passed 10:15". */
export function statusWords(run: Run): string {
  switch (run.status) {
    case "queued":
      return run.queue_position ? `Queued, position ${run.queue_position}` : "Queued";
    case "compiling":
      return "Compiling";
    case "simulating":
      return `Simulating ${Math.min(run.scenarios_done + 1, run.scenarios_total || 1)} of ${run.scenarios_total}`;
    case "evaluating":
      return "Evaluating";
  }
  const word = {
    passed: "Passed",
    failed: run.failure_category === "compile_error" ? "Did not compile" : "Failed",
    cancelled: "Cancelled",
    timed_out: "Timed out",
    error: "Could not verify",
  }[run.status];
  return run.finished_at ? `${word} ${formatTime(run.finished_at)}` : word;
}
