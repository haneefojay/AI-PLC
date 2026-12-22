"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import { sharedSpecSync } from "@/components/run/draft-registry";
import { handleUnauthorized } from "@/components/session/session";
import { usageKey } from "@/lib/api/runs";
import { confirmSpec, patchSpec, sendSpecMessage, specQuery } from "@/lib/api/spec";

import { SpecSync, type SpecSnapshot } from "./spec-sync";

export interface SpecHandle {
  snapshot: SpecSnapshot;
  sync: SpecSync;
}

/** The project's spec draft, its conversation and confirmed versions, kept in step (§14). */
export function useSpec(userId: string, projectId: string): SpecHandle {
  const queryClient = useQueryClient();
  const sync = useMemo(
    () =>
      sharedSpecSync(
        userId,
        projectId,
        () =>
          new SpecSync(
            {
              get: () => queryClient.fetchQuery({ ...specQuery(projectId), staleTime: 0 }),
              patch: (body) => patchSpec(projectId, body),
              confirm: (revision) => confirmSpec(projectId, revision),
              send: (body, onText) =>
                sendSpecMessage(projectId, body, onText).finally(
                  // A reply spends the month's AI budget.
                  () => void queryClient.invalidateQueries({ queryKey: usageKey }),
                ),
            },
            () => handleUnauthorized(queryClient),
          ),
      ),
    [userId, projectId, queryClient],
  );
  const snapshot = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);

  // On every return to the page and to the window: someone else may have changed the draft.
  useEffect(() => {
    void sync.load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void sync.load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void sync.flush();
    };
  }, [sync]);

  const unsent = snapshot.sync.kind !== "saved" || snapshot.pending !== null;
  useEffect(() => {
    if (!unsent) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsent]);

  return { snapshot, sync };
}
