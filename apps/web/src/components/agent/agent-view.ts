import type { AgentRound, IoSpec, Run, RunReport, SpecVersion, Usage } from "@aiplc/ts-contracts";

import { isTerminal } from "@/lib/api/runs";

import type { AgentActivity } from "../run/live-run";
import { count, isConfirmed, versionNumber } from "./spec-model";
import type { SpecSnapshot, TurnFailure } from "./spec-sync";

/** The words of design spec §14, in one place and without React. */

export const NO_PLANT = "No plant";
export const LEVEL_1 = "Level 1: scripted inputs, no plant physics";
export const LEVEL_3 = "Level 3: simulated plant with injected faults";
export const MESSAGE_LIMIT = 4000;

export function failureWords(why: TurnFailure): { title: string; detail: string } {
  const unchanged = "Your draft is unchanged.";
  if (why.kind === "interrupted") {
    return { title: "The reply was interrupted. Nothing was changed.", detail: "Send it again." };
  }
  if (why.kind === "refused") {
    const { error } = why;
    if (error.code === "email_not_verified") {
      return { title: "Verify your email to use the agent.", detail: unchanged };
    }
    if (error.status === 429) {
      const wait = error.retryAfterSeconds;
      return {
        title: "Too many messages in a short time.",
        detail: wait ? `Try again in ${count(wait, "second")}.` : "Try again in a minute.",
      };
    }
    return { title: error.message, detail: unchanged };
  }
  switch (why.code) {
    case "budget_exhausted":
      return {
        title: "Not enough AI budget is left this month.",
        detail: `${unchanged} You can still edit the spec and write the program yourself.`,
      };
    case "ai_paused":
      return {
        title: "AI is paused by Zoralogic.",
        detail: `${unchanged} You can still edit the spec and write the program yourself.`,
      };
    case "provider_error":
      return {
        title: "The AI provider did not answer.",
        detail: `${unchanged} Try again shortly.`,
      };
    case "invalid_reply":
      return {
        title: "The agent's reply was not a valid spec.",
        detail: `${unchanged} Try again.`,
      };
    case "conflict":
      return {
        title: "The draft changed elsewhere while you were writing.",
        detail: "The newer draft is shown now. Check it, then send your message again.",
      };
    default:
      return { title: "The agent could not reply.", detail: unchanged };
  }
}

export function budgetWords(usage: Usage | undefined): { words: string; none: boolean } | null {
  const used = usage?.ai?.used_usd;
  const limit = usage?.ai?.limit_usd;
  if (used === undefined || limit === undefined) return null;
  return { words: `US$${used.toFixed(2)} of ${limit.toFixed(2)}`, none: used >= limit };
}

/** Why the spec cannot be confirmed now, in the order the engineer can act; null when it can. */
export function confirmBlockedReason(snapshot: SpecSnapshot): string | null {
  const { draft, problems, sync, pending } = snapshot;
  if (pending) return "Waiting for the agent's reply";
  if (!draft) {
    return snapshot.server?.messages.length
      ? "Answer the agent first"
      : "Describe your process first";
  }
  if (sync.kind === "conflict") return "Choose which draft to keep";
  if (draft.open_questions.length) {
    return `Answer ${count(draft.open_questions.length, "question")} first`;
  }
  if (problems.length) return `Fix ${count(problems.length, "problem")} first`;
  if (sync.kind === "refused") return "The draft was refused";
  if (sync.kind === "offline") return "Offline";
  if (sync.kind === "saving") return "Saving…";
  return null;
}

export type StageState = "done" | "current" | "todo" | "locked";
export interface Stage {
  /** Stages outside the workspace open a separate page. */
  href?: string;
  id: "describe" | "spec" | "generate" | "review" | "deploy";
  name: string;
  state: StageState;
  /** The result beside the name: "v2 confirmed", "round 2", "passed". */
  detail: string | null;
}

const OUTCOME: Partial<Record<Run["status"], string>> = {
  passed: "passed",
  failed: "failed",
  cancelled: "cancelled",
  timed_out: "timed out",
  error: "not verified",
};

/** The first three stages of the bar (design spec §14.1). `run` is the latest agent run. */
export function stages(input: {
  draft: IoSpec | null;
  plantId: string | null | undefined;
  versions: readonly SpecVersion[];
  run: Pick<Run, "status" | "spec_version_id"> | null;
  round: number | null;
  needsPlant?: boolean;
}): Stage[] {
  const { draft, versions, run } = input;
  const latest = versions.at(-1);
  const confirmed = isConfirmed(draft, input.plantId ?? null, versions);
  const reviewing = confirmed && input.needsPlant;
  const active = !!run && !isTerminal(run.status);
  // An outcome of an older version says nothing about the one confirmed now.
  const current = run && run.spec_version_id === latest?.id ? run : null;
  const passed = confirmed && current?.status === "passed";
  return [
    {
      id: "describe",
      name: "Describe",
      state: draft ? "done" : "current",
      detail: null,
    },
    {
      id: "spec",
      name: "Spec",
      state: reviewing ? "current" : confirmed ? "done" : draft ? "current" : "todo",
      detail: reviewing
        ? "review plant"
        : confirmed
          ? `v${versions.length} confirmed`
          : draft
            ? "needs you"
            : null,
    },
    {
      id: "generate",
      name: "Generate & verify",
      state:
        !latest || reviewing
          ? "locked"
          : passed
            ? "done"
            : active || confirmed
              ? "current"
              : "todo",
      detail: reviewing
        ? "Confirm the plant first"
        : !latest
          ? null
          : active
            ? input.round
              ? `round ${input.round}`
              : "starting"
            : current
              ? (OUTCOME[current.status] ?? null)
              : null,
    },
  ];
}

export type RoundTone = "passed" | "failed" | "working" | "unknown";

/** The distinct checks that failed in a round, each with the scenarios it failed in. */
export function failedChecks(
  round: AgentRound,
): { id: string; text: string | null; scenarios: AgentRound["failures"] }[] {
  const byId = new Map<
    string,
    { id: string; text: string | null; scenarios: AgentRound["failures"] }
  >();
  for (const failure of round.failures) {
    const seen = byId.get(failure.id);
    if (seen) seen.scenarios.push(failure);
    else byId.set(failure.id, { id: failure.id, text: failure.text ?? null, scenarios: [failure] });
  }
  return [...byId.values()];
}

/**
 * A round's state in words. "Passed" only for the round the run kept and only when the run itself
 * passed: an empty list of failures alone proves nothing (index §5, no false pass).
 */
export function roundState(
  round: AgentRound,
  run: Pick<Run, "status">,
  last: boolean,
): { tone: RoundTone; words: string } {
  if (round.compile && !round.compile.ok) return { tone: "failed", words: "Did not compile" };
  const failed = failedChecks(round).length;
  if (failed) return { tone: "failed", words: `${count(failed, "check")} failed` };
  if (run.status === "passed" && round.selected) return { tone: "passed", words: "Passed" };
  if (!isTerminal(run.status) && last) return { tone: "working", words: "Checking" };
  return { tone: "unknown", words: "Not finished" };
}

const TOOLS: Record<string, string> = {
  get_scenario: "Reading the specification",
  render_ladder: "Writing the ladder",
  compile_program: "Compiling",
  run_simulation: "Simulating",
  inject_fault: "Injecting a fault",
  check_assertions: "Checking the results",
};

/** What the agent is doing now: "Compiling". An unknown tool is named as it is. */
export function activityWords(activity: AgentActivity | null): string {
  return activity ? (TOOLS[activity.tool] ?? activity.tool) : "Starting";
}

/** How an agent run ended, above its report; null when the report's own headline says it all. */
export function agentOutcome(
  run: Pick<Run, "status" | "failure_category">,
  report: RunReport | undefined,
  rounds: readonly AgentRound[] | undefined,
): string | null {
  const nothing = "Nothing is concluded about the program.";
  switch (run.failure_category) {
    case "budget_exhausted":
      return `Not enough AI budget is left this month. ${nothing}`;
    case "ai_paused":
      return `AI is paused by Zoralogic. ${nothing}`;
    case "provider_error":
      return `The AI provider did not answer. ${nothing}`;
    case "no_usable_program":
      return `The agent gave no program that can be used. ${nothing}`;
  }
  if (report?.provenance.stop_reason !== "round_cap") return null;
  const stopped = rounds?.length ? `Stopped after ${count(rounds.length, "round")}.` : "Stopped.";
  if (run.failure_category === "compile_error") {
    return `${stopped} The best attempt does not compile.`;
  }
  const failed = new Set(
    report.scenarios.flatMap((s) =>
      s.assertions.filter((a) => a.status === "failed").map((a) => a.id),
    ),
  ).size;
  return `${stopped} The best attempt still fails ${count(failed, "check")}.`;
}

/** One message out of the answers to the draft's open questions; null when none was given. */
export function answersMessage(
  questions: readonly string[],
  answers: readonly string[],
): string | null {
  const given = questions.flatMap((question, i) => {
    const answer = answers[i]?.trim();
    return answer ? [`${question}\n${answer}`] : [];
  });
  return given.length ? given.join("\n\n") : null;
}

export function specVersionLabel(versions: readonly SpecVersion[], id?: string | null) {
  const number = versionNumber(versions, id ?? null);
  return number ? `Spec v${number}` : "Spec";
}
