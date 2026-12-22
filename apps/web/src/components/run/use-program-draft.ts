"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { handleUnauthorized } from "@/components/session/session";
import { deleteDraft, draftQuery, putDraft } from "@/lib/api/runs";
import { readLocalCopy, writeLocalCopy } from "@/lib/drafts/local-drafts";
import { usePersistentFlag } from "@/lib/use-persistent-flag";

import { sharedDraftSync } from "./draft-registry";
import { type BaseVersion, DraftSync, type DraftSnapshot } from "./draft-sync";

/** The Autosave setting (design spec §13.5): a preference, kept on sign-out. */
export const AUTOSAVE_KEY = "zoralogic-autosave";

export function useAutosave(): [boolean, (on: boolean) => void] {
  return usePersistentFlag(AUTOSAVE_KEY, true);
}

export interface ProgramDraftHandle {
  snapshot: DraftSnapshot;
  sync: DraftSync;
}

/**
 * The workspace editor's draft for one project (runs.md §1a, design spec §13.5).
 *
 * `latest` is the project's newest version (null when it has none, undefined while it loads); the
 * draft opens once it is known. While anything exists only in this browser, leaving the page asks
 * first (`beforeunload`).
 */
export function useProgramDraft(options: {
  projectId: string;
  userId: string;
  latest: BaseVersion | null | undefined;
  readOnly: boolean;
}): ProgramDraftHandle {
  const { projectId, userId, latest, readOnly } = options;
  const queryClient = useQueryClient();
  const [autosave] = useAutosave();

  const sync = useMemo(
    () =>
      sharedDraftSync(
        userId,
        projectId,
        () =>
          new DraftSync({
            api: {
              // Always the server's current draft when the editor opens, never a cached one.
              get: () => queryClient.fetchQuery({ ...draftQuery(projectId), staleTime: 0 }),
              put: (body) => putDraft(projectId, body),
              remove: (revision) => deleteDraft(projectId, revision),
            },
            local: {
              read: () => readLocalCopy(userId, projectId),
              write: (copy) => writeLocalCopy({ ...copy, userId, projectId }),
            },
            // The real values are set by the effects below, in the same commit, before any edit.
            autosave: true,
            readOnly: true,
            onUnauthorized: () => handleUnauthorized(queryClient),
          }),
      ),
    [projectId, userId, queryClient],
  );

  // Open once the latest version is known, and again on every return to the page (Next keeps a
  // page that was left, hidden), unless it holds edits the server does not have.
  const ready = latest !== undefined;
  const latestRef = useRef(latest);
  useEffect(() => {
    latestRef.current = latest;
  });
  useEffect(() => {
    sync.resume();
    if (ready && !sync.hasEdits()) void sync.load(latestRef.current ?? null);
    return () => sync.leave();
  }, [sync, ready]);

  useEffect(() => sync.setAutosave(autosave), [sync, autosave]);
  useEffect(() => sync.setReadOnly(readOnly), [sync, readOnly]);

  const snapshot = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);

  // The last guard: the browser's own unsaved-changes warning.
  const unsynced = snapshot.unsynced;
  useEffect(() => {
    if (!unsynced) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = ""; // older browsers need it set
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [unsynced]);

  // Back online: send what waited.
  useEffect(() => {
    const onOnline = () => sync.retry();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [sync]);

  return { snapshot, sync };
}
