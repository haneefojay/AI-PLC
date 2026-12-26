"use client";

import type { PlantState } from "@aiplc/ts-contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { isApiError } from "@/lib/api/errors";
import {
  catalogueQuery,
  confirmPlant,
  patchPlant,
  proposalQuery,
  proposePlant,
} from "@/lib/api/plant-composer";
import { usageKey } from "@/lib/api/runs";

import { prepareEdit, type Changes } from "./parameters";

type Job = "propose" | "save" | "confirm";
type Local = { base: PlantState; changes: Changes };

/** Keep edits attached to the revision the engineer saw. Only a successful save can advance it. */
export function useProposal(project: string, enabled: boolean, editable: boolean, online: boolean) {
  const client = useQueryClient();
  const query = proposalQuery(project);
  const [local, setLocal] = useState<Local | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const busy = useRef(false);
  const [failure, setFailure] = useState<{ job: Job; error: unknown } | null>(null);
  const read = useQuery({ ...query, enabled });
  // A second observer (e.g. the narrow view) can refresh the query. Never overlay
  // unsaved values on a different proposal or another engineer's revision.
  const state = local?.base ?? read.data;
  const catalogue = useQuery({ ...catalogueQuery, enabled: enabled && !!state?.detail });
  const edit = useMemo(
    () =>
      state && catalogue.data ? prepareEdit(state, catalogue.data, local?.changes ?? {}) : null,
    [state, catalogue.data, local],
  );
  const conflict =
    (isApiError(failure?.error) && failure.error.status === 409) ||
    (!!local && local.base.revision !== read.data?.revision);
  const { mutateAsync } = useMutation({
    mutationFn: (send: () => Promise<PlantState>) => send(),
    networkMode: "always",
  });

  function change(key: string, value: string) {
    if (!editable || !state || state.status !== "draft" || conflict || job === "confirm") return;
    setLocal((prev) => ({
      base: prev?.base ?? state,
      changes: { ...prev?.changes, [key]: value },
    }));
    setFailure(null);
  }

  async function write(
    kind: Job,
    version?: string,
    start?: (spec: string, plant: string) => Promise<void>,
  ) {
    if (!enabled || !editable || !online || busy.current || !state || conflict || read.isError)
      return;
    if (
      kind === "confirm" &&
      (!start || !version || version !== state.spec_version_id || blockedReason())
    )
      return;
    if (kind !== "propose" && (!edit?.valid || state.status !== "draft" || !state.detail)) return;
    if (kind === "propose" && (!version || local || state.status === "proposing")) return;
    busy.current = true;
    setJob(kind);
    setFailure(null);
    let operation = kind;
    try {
      await client.cancelQueries({ queryKey: query.queryKey });
      let current = state;
      const publish = (next: PlantState) => {
        client.setQueryData(query.queryKey, next);
        current = next;
      };
      if (kind === "propose" && version) {
        publish(
          await mutateAsync(() =>
            proposePlant(project, { revision: state.revision, spec_version_id: version }),
          ),
        );
        return;
      }
      if (local && edit) {
        operation = "save";
        const saved = await mutateAsync(() =>
          patchPlant(project, { revision: local.base.revision, components: edit.components }),
        );
        publish(saved);
        // A second keystroke during PATCH belongs to the next save.
        setLocal((latest) => (latest && latest !== local ? { ...latest, base: saved } : null));
      }
      if (kind === "confirm" && start && current.spec_version_id === version && current.detail) {
        operation = "confirm";
        const locked = await mutateAsync(() => confirmPlant(project, current.revision));
        if (
          locked.status !== "confirmed" ||
          !locked.spec_version_id ||
          locked.spec_version_id !== version ||
          !locked.detail ||
          locked.detail.definition.id !== current.detail.definition.id ||
          locked.detail.version !== current.detail.version
        )
          throw new Error("The confirmed model differs from the reviewed plant.");
        publish(locked);
        await start(locked.spec_version_id, locked.detail.definition.id);
      }
    } catch (error) {
      setFailure({ job: operation, error });
    } finally {
      busy.current = false;
      setJob(null);
    }
  }

  const save = useEffectEvent(() => {
    void write("save");
  });
  const ready =
    enabled &&
    editable &&
    online &&
    !!local &&
    !!edit?.valid &&
    !failure &&
    !job &&
    !conflict &&
    !read.isError;
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(save, 800);
    return () => clearTimeout(timer);
  }, [ready, local]);
  useEffect(() => {
    if (!local) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [local]);
  useEffect(() => {
    if (state?.status === "draft" || state?.status === "failed")
      void client.invalidateQueries({ queryKey: usageKey });
  }, [client, state?.status]);

  async function reload() {
    if (busy.current) return;
    const next = await read.refetch();
    if (next.isSuccess) {
      setLocal(null);
      setFailure(null);
    }
  }
  function blockedReason() {
    if (!online) return "Offline";
    if (conflict) return "Reload the changed plant";
    if (read.isError) return "Plant unavailable";
    if (state?.status === "proposing") return "Proposing plant…";
    if (!state || read.isFetching) return "Loading plant…";
    if (job) return "Saving…";
    if (state.status === "draft") {
      if (!edit || catalogue.isError) return "Parameter limits unavailable";
      if (!edit.valid) return "Check the parameters";
      if (failure?.job === "save") return "Resolve the unsaved edit";
    }
    return null;
  }

  return {
    state,
    edit,
    change,
    job,
    dirty: !!local,
    conflict,
    blocked: blockedReason(),
    failure,
    read,
    catalogue,
    reload,
    write,
  };
}
export type Proposal = ReturnType<typeof useProposal>;
