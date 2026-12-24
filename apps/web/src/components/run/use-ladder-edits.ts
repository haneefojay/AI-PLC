"use client";

import type { LadderCompilation, LadderModel, ProgramLadder } from "@aiplc/ts-contracts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import {
  countEdits,
  editedElements,
  faultsOf,
  type LadderFault,
} from "@/components/ladder/ladder-edit";
import type { ElementPath } from "@/components/ladder/ladder-model";
import { isApiError } from "@/lib/api/errors";
import { compileLadder, programLadderQuery } from "@/lib/api/ladder";

import { sharedLadderEdits } from "./draft-registry";

interface Pending {
  /** The version the edits were made on. */
  baseId: string;
  model: LadderModel;
}

/** The ladder edits of a project that are not saved (design spec §15.6): only in this tab. */
export class LadderEditStore {
  private value: Pending | null = null;
  private readonly listeners = new Set<() => void>();

  get = (): Pending | null => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(next: Pending | null): void {
    if (next === this.value) return;
    this.value = next;
    for (const listener of this.listeners) listener();
  }
}

/** The ST an edited ladder compiles to. The same model always gives the same answer. */
function previewQuery(model: LadderModel | null) {
  return queryOptions({
    queryKey: ["ladder", "preview", model] as const,
    queryFn: ({ signal }) => compileLadder(model!, signal),
    enabled: model !== null,
    staleTime: Infinity,
    gcTime: 60_000,
    // Problems are an answer, not a failure to try again.
    retry: false,
  });
}

export interface LadderEdits {
  /** The edited ladder, or null when nothing differs from the saved version. */
  model: LadderModel | null;
  elements: ReadonlyMap<string, readonly ElementPath[]>;
  count: number;
  /** The edited ladder's ST, once checked. */
  preview: LadderCompilation | null;
  check: "ok" | "checking" | "failed";
  faults: readonly LadderFault[];
  edit: (model: LadderModel) => void;
  discard: () => void;
  retryCheck: () => void;
}

/** The unsaved edits of the draft's ladder program, `baseId`; null for an ST program. */
export function useLadderEdits(
  userId: string,
  projectId: string,
  baseId: string | null,
): LadderEdits {
  const store = useMemo(
    () => sharedLadderEdits(userId, projectId, () => new LadderEditStore()),
    [userId, projectId],
  );
  const pending = useSyncExternalStore(store.subscribe, store.get, () => null);
  const saved: ProgramLadder | undefined = useQuery({
    ...programLadderQuery(baseId ?? ""),
    enabled: baseId !== null,
  }).data;
  const ladder = saved?.ladder ?? null;
  const mine = pending !== null && pending.baseId === baseId ? pending.model : null;
  const elements = useMemo(
    () => (ladder && mine ? editedElements(ladder, mine) : NO_ELEMENTS),
    [ladder, mine],
  );
  const count = useMemo(() => (ladder && mine ? countEdits(ladder, mine) : 0), [ladder, mine]);
  const model = count ? mine : null;

  const check = useQuery(previewQuery(model));
  const problems =
    model && isApiError(check.error) && check.error.status === 422 ? check.error.details : null;
  const faults = useMemo(() => {
    if (!model || !problems) return [];
    const found = faultsOf(model, problems);
    return found.length ? found : [{ rung: null, path: "", message: "The ladder has a problem." }];
  }, [model, problems]);

  // Edits exist only in this tab: leaving the page asks first.
  const unsaved = model !== null;
  useEffect(() => {
    if (!unsaved) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = ""; // older browsers need it set
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [unsaved]);

  return {
    model,
    elements: model ? elements : NO_ELEMENTS,
    count,
    preview: (model && check.data) || null,
    check:
      !model || check.isSuccess || faults.length ? "ok" : check.isError ? "failed" : "checking",
    faults,
    edit: (next) => {
      if (baseId) store.set({ baseId, model: next });
    },
    discard: () => store.set(null),
    retryCheck: () => void check.refetch(),
  };
}

const NO_ELEMENTS: ReadonlyMap<string, readonly ElementPath[]> = new Map();
