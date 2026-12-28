"use client";

import { meKey } from "@/lib/api/auth";
import type { Run } from "@aiplc/ts-contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import { handleUnauthorized } from "@/components/session/session";
import { isTerminal, reportQuery, runKey, runListKey, usageKey } from "@/lib/api/runs";

import { EMPTY_LIVE_RUN } from "./live-run";
import { RunEventStream, type RunStreamSnapshot, runEventsUrl } from "./run-event-stream";

const IDLE: RunStreamSnapshot = {
  live: EMPTY_LIVE_RUN,
  connection: "closed",
  traces: new Map(),
  brokenTraces: new Set(),
  internals: new Map(),
};

const subscribeNothing = () => () => {};

/**
 * Live events for one run (design spec §13.10). Pass `null` for no run. The stream updates the
 * run's status in the query cache as stages change, and on `completed` re-reads the run, its
 * report, the project's run list and usage, so the final view is always the stored report.
 */
export function useRunEvents(
  run: Pick<Run, "id" | "plant_id" | "project_id" | "lane"> | null,
  options: { enabled?: boolean } = {},
): RunStreamSnapshot {
  const enabled = options.enabled ?? true;
  const queryClient = useQueryClient();
  const runId = run?.id ?? null;
  const plantId = run?.plant_id ?? "";
  const projectId = run?.project_id ?? "";
  const long = run?.lane === "long";
  // Building the stream has no side effects; the effect below starts and stops it.
  const stream = useMemo(() => {
    if (!runId || !enabled) return null;
    return new RunEventStream({
      runId,
      plantId,
      url: (afterSeq) => runEventsUrl(runId, afterSeq, window.location),
      isOnline: () => navigator.onLine,
      onUnauthorized: () => handleUnauthorized(queryClient),
      onPolicyRequired: () => void queryClient.invalidateQueries({ queryKey: meKey }),
      onCompleted: () => {
        void queryClient.invalidateQueries({ queryKey: runKey(runId) });
        void queryClient.invalidateQueries({ queryKey: reportQuery(runId).queryKey });
        void queryClient.invalidateQueries({ queryKey: runListKey(projectId) });
        void queryClient.invalidateQueries({ queryKey: usageKey });
      },
    });
  }, [runId, plantId, projectId, enabled, queryClient]);

  useEffect(() => {
    if (!stream || !runId) return;
    let lastStatus: string | null = null;
    let lastScenario: string | null = null;
    const unsubscribe = stream.subscribe(() => {
      const { status, scenarios } = stream.getSnapshot().live;
      // The estimate of the time left is the API's: read again as each scenario of a long run starts.
      const scenario = scenarios.find((s) => s.state === "running")?.id ?? null;
      if (long && scenario !== null && scenario !== lastScenario) {
        lastScenario = scenario;
        void queryClient.invalidateQueries({ queryKey: runKey(runId) });
      }
      if (status === null || status === lastStatus) return;
      lastStatus = status;
      // A final status comes only from the stored run, re-read on `completed`: written here it
      // would close this stream before `completed` arrives, and usage and history would go stale.
      if (isTerminal(status)) return;
      queryClient.setQueryData<Run>(runKey(runId), (old) => (old ? { ...old, status } : old));
    });
    const onOnline = () => stream.retryNow();
    window.addEventListener("online", onOnline);
    stream.start();
    return () => {
      window.removeEventListener("online", onOnline);
      unsubscribe();
      stream.stop();
    };
  }, [stream, runId, long, queryClient]);

  return useSyncExternalStore(
    stream?.subscribe ?? subscribeNothing,
    stream ? stream.getSnapshot : () => IDLE,
    () => IDLE,
  );
}
