import type { LadderCompilation, LadderModel, ProgramLadder } from "@aiplc/ts-contracts";
import { queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";
import { programsKey } from "./runs";

/** `ladder.v1` (docs/specs/ladder-model.md §5): a version's ladder and the compile preview. */

/** A version never changes, so its ladder never goes stale. `ladder` is null for an ST program. */
export function programLadderQuery(programId: string) {
  return queryOptions({
    queryKey: [...programsKey, "ladder", programId] as const,
    queryFn: ({ signal }): Promise<ProgramLadder> =>
      unwrap(
        api.GET("/v1/programs/{program_id}/ladder", {
          params: { path: { program_id: programId } },
          signal,
        }),
      ),
    staleTime: Infinity,
  });
}

/** The ST a ladder would be saved as. Stores nothing; a ladder with problems is a 422. */
export function compileLadder(
  ladder: LadderModel,
  signal?: AbortSignal,
): Promise<LadderCompilation> {
  return unwrap(api.POST("/v1/ladder/compile", { body: { ladder }, signal }));
}

/** Save a ladder as a new version. The server compiles it, so its ST can never disagree with it. */
export function saveLadder(projectId: string, ladder: LadderModel, label: string | null = null) {
  return unwrap(
    api.POST("/v1/projects/{project_id}/programs", {
      params: { path: { project_id: projectId } },
      body: { source_kind: "ladder", ladder, label },
    }),
  );
}
