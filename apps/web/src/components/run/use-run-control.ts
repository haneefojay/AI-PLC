"use client";

import type { LadderModel, ProgramVersion, Run } from "@aiplc/ts-contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { ApiError, isApiError } from "@/lib/api/errors";
import { saveLadder } from "@/lib/api/ladder";
import {
  cancelRun,
  createRun,
  programListKey,
  runKey,
  runListKey,
  saveProgram,
  usageKey,
} from "@/lib/api/runs";
import { createAgentRun } from "@/lib/api/spec";
import { formatTime } from "@/lib/time";

/** Why Run was refused by the API (design spec §13.2): shown beside the button. */
export function refusalReason(error: ApiError): string | null {
  if (error.code === "email_not_verified") return "Verify your email to start runs";
  if (error.status === 429) {
    const detail = error.details?.[0] as { quota?: string; resets_at?: string | null } | undefined;
    if (detail?.quota === "concurrent_runs") return "A run is already active";
    if (detail?.quota === "concurrent_long_runs") return "A long run is already active";
    if (detail?.quota === "daily_runs") {
      return detail.resets_at
        ? `Daily limit reached · next run at ${formatTime(detail.resets_at)}`
        : "Daily limit reached";
    }
  }
  return null;
}

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

/**
 * What Run runs. Text that is unchanged since its version is that version: saving it again would
 * turn an older ladder program into an ST version without its ladder (design spec §15.5).
 */
export type ProgramToRun =
  | { kind: "saved"; id: string }
  | { kind: "st"; source: string }
  /** A ladder with edits that are not saved. */
  | { kind: "ladder"; ladder: LadderModel };

/**
 * Run and Stop (design spec §13.2). Run saves an edited program as a version, then starts a run on
 * it with one idempotency key per click: a double click or a retried request never starts two runs.
 */
export function useRunControl(options: {
  projectId: string;
  /** Before the run: the version was saved (the draft moves onto it). */
  onVersionSaved: (version: ProgramVersion, kind: "st" | "ladder") => Promise<void> | void;
  onStarted?: (run: Run) => void;
}) {
  const queryClient = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const inFlight = useRef(false);

  const startWith = async (create: (key: string) => Promise<Run>) => {
    if (inFlight.current) return; // one click is one run
    inFlight.current = true;
    setStarting(true);
    setRefused(null);
    const key = newKey();
    try {
      const run = await create(key);
      queryClient.setQueryData(runKey(run.id), run);
      await queryClient.invalidateQueries({ queryKey: runListKey(options.projectId) });
      void queryClient.invalidateQueries({ queryKey: usageKey });
      options.onStarted?.(run);
    } catch (error) {
      const apiError = isApiError(error) ? error : ApiError.fromNetworkError(error);
      const reason = refusalReason(apiError);
      if (reason) {
        setRefused(reason);
        toast.warning("The run was not started", { description: reason });
        void queryClient.invalidateQueries({ queryKey: usageKey });
      } else if (apiError.status !== 401) {
        toast.error("Could not start the run", { description: apiError.message });
      }
    } finally {
      inFlight.current = false;
      setStarting(false);
    }
  };

  const start = (program: ProgramToRun, plantId: string) =>
    startWith(async (key) => {
      if (program.kind === "saved")
        return createRun({ program_id: program.id, plant_id: plantId }, key);
      const version =
        program.kind === "ladder"
          ? await saveLadder(options.projectId, program.ladder)
          : await saveProgram(options.projectId, { source: program.source });
      void queryClient.invalidateQueries({ queryKey: programListKey(options.projectId) });
      await options.onVersionSaved(version, program.kind);
      return createRun({ program_id: version.id, plant_id: plantId }, key);
    });

  /** Generate, verify and repair a program for a confirmed spec version (design spec §14.1). */
  const startAgent = (specVersionId: string, plantId: string | null) =>
    startWith((key) => createAgentRun({ spec_version_id: specVersionId, plant_id: plantId }, key));

  const stop = async (run: Run) => {
    if (stopping === run.id) return;
    setStopping(run.id);
    try {
      const updated = await cancelRun(run.id);
      queryClient.setQueryData(runKey(run.id), updated);
    } catch (error) {
      if (!isApiError(error) || error.status !== 401) {
        toast.error("Could not stop the run", {
          description: isApiError(error) ? error.message : undefined,
        });
      }
      setStopping(null);
    }
  };

  return {
    start,
    startAgent,
    stop,
    starting,
    /** The run whose stop was requested (until it finishes). */
    stopping,
    refused,
    clearRefused: () => setRefused(null),
  };
}
