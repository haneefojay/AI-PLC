import type { PlantDetail } from "@aiplc/ts-contracts";
import { queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";

/**
 * Plants change only when the API restarts with new plant files, so the catalogue and a plant's
 * definition stay fresh for five minutes; a reference trace is keyed by the plant's version hash
 * and never goes stale (docs/specs/plants.md, "Caching").
 */
export const PLANT_STALE_MS = 5 * 60_000;

/** `GET /v1/plants`: every plant the API loaded, with its scenarios. */
export const plantsQuery = queryOptions({
  queryKey: ["plants", "list"] as const,
  queryFn: ({ signal }) => unwrap(api.GET("/v1/plants", { signal })),
  staleTime: PLANT_STALE_MS,
});

/** `GET /v1/plants/{id}`: the definition, its version hash and the fixed safety rules. */
export function plantQuery(plantId: string) {
  return queryOptions({
    queryKey: ["plants", "detail", plantId] as const,
    // openapi-fetch widens the interlock pair (a two-item tuple) to an array; the API returns the
    // contract's shape, so the result is typed as the contract's PlantDetail.
    queryFn: async ({ signal }): Promise<PlantDetail> =>
      (await unwrap(
        api.GET("/v1/plants/{plant_id}", { params: { path: { plant_id: plantId } }, signal }),
      )) as PlantDetail,
    staleTime: PLANT_STALE_MS,
  });
}

/**
 * `GET /v1/plants/{id}/reference-trace?scenario=`: the golden program's recorded run. The key
 * carries the plant's version hash, so a changed plant never shows an old trace.
 */
export function referenceTraceQuery(plantId: string, version: string, scenario: string) {
  return queryOptions({
    queryKey: ["plants", "reference-trace", plantId, version, scenario] as const,
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/plants/{plant_id}/reference-trace", {
          params: { path: { plant_id: plantId }, query: { scenario } },
          signal,
        }),
      ),
    staleTime: Infinity,
  });
}
