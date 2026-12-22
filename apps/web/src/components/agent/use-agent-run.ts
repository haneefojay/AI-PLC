"use client";

import type { AgentRound, Run, RunReport } from "@aiplc/ts-contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import type { LiveRun } from "@/components/run/live-run";
import { isTerminal, programListKey, usageKey } from "@/lib/api/runs";
import { explanationQuery, roundsKey, roundsQuery } from "@/lib/api/spec";

import { agentOutcome } from "./agent-view";

/**
 * The rounds, the explanation and the ending of an agent run (null for any other run). Live events
 * only say when to read again: what is shown always comes from the API.
 */
export function useAgentRun(
  run: Run | null,
  live: LiveRun,
  report: RunReport | undefined,
): {
  run: Run;
  rounds: AgentRound[] | undefined;
  explanation: string | null;
  outcome: string | null;
} | null {
  const queryClient = useQueryClient();
  const agent = run?.mode === "agent" ? run : null;
  const id = agent?.id ?? "";
  const projectId = agent?.project_id ?? "";
  const terminal = agent ? isTerminal(agent.status) : false;
  const rounds = useQuery({ ...roundsQuery(id), enabled: !!agent });
  const explanation = useQuery({
    ...explanationQuery(id),
    enabled: terminal && !!agent?.program_id,
  });

  // A round's program is stored before `program_updated`, its result before the next round or end.
  const { round, programs } = live;
  useEffect(() => {
    if (!id) return;
    void queryClient.invalidateQueries({ queryKey: roundsKey(id) });
    if (terminal) void queryClient.invalidateQueries({ queryKey: usageKey }); // what it spent
  }, [queryClient, id, round, programs, terminal]);
  useEffect(() => {
    if (projectId && programs) {
      void queryClient.invalidateQueries({ queryKey: programListKey(projectId) });
    }
  }, [queryClient, projectId, programs]);

  if (!agent) return null;
  return {
    run: agent,
    rounds: rounds.data,
    explanation: explanation.data ?? null,
    outcome: terminal ? agentOutcome(agent, report, rounds.data) : null,
  };
}
