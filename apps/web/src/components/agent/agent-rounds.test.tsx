import type { AgentRound, Run, RunReport } from "@aiplc/ts-contracts";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EMPTY_LIVE_RUN } from "../run/live-run";
import { AgentRounds, type AgentRoundsProps } from "./agent-rounds";

afterEach(cleanup);

const run = (change: Partial<Run>) =>
  ({ status: "passed", failure_category: null, program_id: "p2", ...change }) as Run;

const round = (n: number, change: Partial<AgentRound> = {}) =>
  ({
    round: n,
    program_id: `p${n}`,
    compile: { ok: true, diagnostics: [] },
    failures: [],
    selected: false,
    ...change,
  }) as AgentRound;

const failing = {
  failures: [
    {
      scenario: "normal",
      id: "A2",
      text: "The motor keeps running",
      failures: [{ start_ms: 2000, end_ms: 4050, message: "" }],
    },
  ],
} as Partial<AgentRound>;

function show(props: Partial<AgentRoundsProps>) {
  const onOpenProgram = vi.fn();
  const onShowInTrace = vi.fn();
  render(
    <AgentRounds
      run={run({})}
      rounds={[]}
      live={null}
      report={undefined}
      specLabel="Spec v1"
      versionOf={(id) => Number(id?.slice(1))}
      onOpenProgram={onOpenProgram}
      onShowInTrace={onShowInTrace}
      {...props}
    />,
  );
  return { onOpenProgram, onShowInTrace };
}

const item = (n: number) => within(screen.getByRole("listitem", { name: `Round ${n}` }));

describe("AgentRounds", () => {
  it("shows a repair: what failed, what changed and which round was kept", () => {
    const { onOpenProgram } = show({ rounds: [round(1, failing), round(2, { selected: true })] });
    expect(item(1).getByText("1 check failed")).toBeVisible();
    expect(item(1).getByText("The motor keeps running", { exact: false })).toBeVisible();
    expect(item(2).getByText("Passed")).toBeVisible();
    expect(item(2).getByText("Kept")).toBeVisible();
    expect(item(1).queryByRole("button", { name: /Review changes/ })).toBeNull();
    fireEvent.click(item(2).getByRole("button", { name: /Review changes/ }));
    expect(onOpenProgram).toHaveBeenCalledWith("p2", "p1");
  });

  it("never says passed for the best attempt of a capped run", () => {
    const { onShowInTrace } = show({
      run: run({ status: "failed", failure_category: "assertions_failed" }),
      rounds: [round(1, failing), round(2, { ...failing, selected: true })],
      report: { provenance: { stop_reason: "round_cap" }, scenarios: [] } as unknown as RunReport,
    });
    expect(screen.getByText(/^Stopped after 2 rounds/)).toBeVisible();
    expect(screen.queryByText("Passed")).toBeNull();
    // Only the kept round has traces.
    expect(item(1).queryByRole("button", { name: /Show in trace/ })).toBeNull();
    fireEvent.click(item(2).getByRole("button", { name: /Show in trace/ }));
    expect(onShowInTrace).toHaveBeenCalledWith({
      scenario: "normal",
      startMs: 2000,
      endMs: 4050,
    });
  });

  it.each([
    ["budget_exhausted", "Not enough AI budget is left this month."],
    ["ai_paused", "AI is paused by Zoralogic."],
    ["provider_error", "The AI provider did not answer."],
    ["no_usable_program", "The agent gave no program that can be used."],
  ] as const)("%s concludes nothing", (failure_category, words) => {
    show({ run: run({ status: "error", failure_category, program_id: null }), rounds: [round(1)] });
    expect(screen.getByText(`${words} Nothing is concluded about the program.`)).toBeVisible();
    expect(item(1).getByText("Not finished")).toBeVisible();
  });

  it("does not call an unfinished round passed while the run goes on", () => {
    show({
      run: run({ status: "simulating" as Run["status"], program_id: null }),
      rounds: [round(1, { compile: null })],
      live: { ...EMPTY_LIVE_RUN, round: 1, activity: { round: 1, tool: "run_simulation" } },
    });
    expect(item(1).getByText("Simulating")).toBeVisible();
    expect(screen.queryByText("Passed")).toBeNull();
  });
});
