import type { ProgramDraft, Run, RunReport, RunStatus } from "@aiplc/ts-contracts";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";
import { isApiError } from "./errors";

/**
 * `runs.v1` (docs/specs/runs.md): program versions and drafts, runs, reports, traces and usage.
 * Every endpoint works in the session's active organisation. Live progress never comes from
 * polling these: it comes from the run-events WebSocket (`useRunEvents`), which updates the run
 * query in place; the report is always re-read from the API once a run has finished.
 */

export const runsKey = ["runs"] as const;
export const programsKey = ["programs"] as const;

export const TERMINAL_STATUSES: readonly RunStatus[] = [
  "passed",
  "failed",
  "cancelled",
  "timed_out",
  "error",
];

export function isTerminal(status: RunStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

// --- program versions -------------------------------------------------------------------------

export const programListKey = (projectId: string) => [...programsKey, "list", projectId] as const;

export function programListQuery(projectId: string) {
  return infiniteQueryOptions({
    queryKey: programListKey(projectId),
    queryFn: ({ signal, pageParam }) =>
      unwrap(
        api.GET("/v1/projects/{project_id}/programs", {
          params: {
            path: { project_id: projectId },
            query: { limit: 50, cursor: pageParam ?? undefined },
          },
          signal,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

/** A version never changes, so its source never goes stale. */
export function programQuery(programId: string) {
  return queryOptions({
    queryKey: [...programsKey, "detail", programId] as const,
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/programs/{program_id}", {
          params: { path: { program_id: programId } },
          signal,
        }),
      ),
    staleTime: Infinity,
  });
}

/** Save a version; the API returns the latest version unchanged when the source is the same. */
export function saveProgram(projectId: string, body: { source: string; label?: string | null }) {
  return unwrap(
    api.POST("/v1/projects/{project_id}/programs", {
      params: { path: { project_id: projectId } },
      body: { source_kind: "st", source: body.source, label: body.label ?? null },
    }),
  );
}

// --- program drafts (runs.md section 1a) ------------------------------------------------------

export const draftKey = (projectId: string) => [...programsKey, "draft", projectId] as const;

export function draftQuery(projectId: string) {
  return queryOptions({
    queryKey: draftKey(projectId),
    queryFn: async ({ signal }) =>
      (
        await unwrap(
          api.GET("/v1/projects/{project_id}/program-draft", {
            params: { path: { project_id: projectId } },
            signal,
          }),
        )
      ).draft,
    // The editor owns the draft once loaded; it is read again only on purpose.
    staleTime: Infinity,
    refetchOnReconnect: false,
  });
}

export function putDraft(
  projectId: string,
  body: { source: string; base_program_id: string | null; revision: number },
): Promise<ProgramDraft> {
  return unwrap(
    api.PUT("/v1/projects/{project_id}/program-draft", {
      params: { path: { project_id: projectId } },
      body,
    }),
  );
}

export async function deleteDraft(projectId: string, revision: number): Promise<void> {
  await unwrap(
    api.DELETE("/v1/projects/{project_id}/program-draft", {
      params: { path: { project_id: projectId }, query: { revision } },
    }),
  );
}

// --- runs -------------------------------------------------------------------------------------

export const runKey = (runId: string) => [...runsKey, "detail", runId] as const;
export const runListKey = (projectId: string) => [...runsKey, "list", projectId] as const;

export function runQuery(runId: string) {
  return queryOptions({
    queryKey: runKey(runId),
    queryFn: ({ signal }) =>
      unwrap(api.GET("/v1/runs/{run_id}", { params: { path: { run_id: runId } }, signal })),
  });
}

export function runListQuery(projectId: string, programId: string | null = null) {
  return infiniteQueryOptions({
    queryKey: [...runListKey(projectId), programId] as const,
    queryFn: ({ signal, pageParam }) =>
      unwrap(
        api.GET("/v1/projects/{project_id}/runs", {
          params: {
            path: { project_id: projectId },
            query: {
              limit: 20,
              cursor: pageParam ?? undefined,
              program_id: programId ?? undefined,
            },
          },
          signal,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

/**
 * Start a run. `idempotencyKey` is made once per click: a double click, or a retry of the same
 * click, never starts a second run (runs.md section 4).
 */
export function createRun(
  body: { program_id: string; plant_id: string },
  idempotencyKey: string,
): Promise<Run> {
  return unwrap(
    api.POST("/v1/runs", {
      body: { ...body, mode: "manual", seed: 0 },
      params: { header: { "Idempotency-Key": idempotencyKey } },
    }),
  );
}

export function cancelRun(runId: string): Promise<Run> {
  return unwrap(api.POST("/v1/runs/{run_id}/cancel", { params: { path: { run_id: runId } } }));
}

/** Finished runs only; a finished report never changes. */
export function reportQuery(runId: string) {
  return queryOptions({
    queryKey: [...runsKey, "report", runId] as const,
    queryFn: ({ signal }): Promise<RunReport> =>
      unwrap(api.GET("/v1/runs/{run_id}/report", { params: { path: { run_id: runId } }, signal })),
    staleTime: Infinity,
  });
}

/** A stored trace is immutable and checked against its hash by the API. */
export function runTraceQuery(runId: string, scenario: string) {
  return queryOptions({
    queryKey: [...runsKey, "trace", runId, scenario] as const,
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/runs/{run_id}/trace", {
          params: { path: { run_id: runId }, query: { scenario } },
          signal,
        }),
      ),
    staleTime: Infinity,
  });
}

/** A ladder's internal values in a finished run; null when none were recorded (display only). */
export function runInternalsQuery(runId: string, scenario: string) {
  return queryOptions({
    queryKey: [...runsKey, "internal-values", runId, scenario] as const,
    queryFn: async ({ signal }) => {
      try {
        return await unwrap(
          api.GET("/v1/runs/{run_id}/internal-values", {
            params: { path: { run_id: runId }, query: { scenario } },
            signal,
          }),
        );
      } catch (error) {
        if (isApiError(error) && error.status === 404) return null;
        throw error;
      }
    },
    staleTime: Infinity,
  });
}

// --- usage ------------------------------------------------------------------------------------

export const usageKey = ["me", "usage"] as const;

export const usageQuery = queryOptions({
  queryKey: usageKey,
  queryFn: ({ signal }) => unwrap(api.GET("/v1/me/usage", { signal })),
});
