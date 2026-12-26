import type { ChangePlant, PlantState, Propose } from "@aiplc/ts-contracts";
import { queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";

/** plant-composer.v1. A project has one current proposal, including while the job runs. */
// As in benchQuery, openapi-fetch widens the interlock pair to a string array.
const path = "/v1/projects/{project_id}/plant";
const params = (project_id: string) => ({ path: { project_id } });

export function proposalQuery(project: string) {
  return queryOptions({
    queryKey: ["plant-proposal", project] as const,
    queryFn: ({ signal }): Promise<PlantState> =>
      unwrap(api.GET(path, { params: params(project), signal })) as Promise<PlantState>,
    staleTime: 0,
    refetchOnReconnect: false,
    refetchInterval: (query) =>
      query.state.data?.status === "proposing" && !query.state.error ? 1000 : false,
  });
}

export const catalogueQuery = queryOptions({
  queryKey: ["plant-components"],
  queryFn: ({ signal }) => unwrap(api.GET("/v1/plant-components", { signal })),
  staleTime: Infinity,
});

export function proposePlant(project: string, body: Propose): Promise<PlantState> {
  return unwrap(
    api.POST(`${path}/propose`, { params: params(project), body }),
  ) as Promise<PlantState>;
}

export function patchPlant(project: string, body: ChangePlant): Promise<PlantState> {
  return unwrap(api.PATCH(path, { params: params(project), body })) as Promise<PlantState>;
}

export function confirmPlant(project: string, revision: number): Promise<PlantState> {
  return unwrap(
    api.POST(`${path}/confirm`, { params: params(project), body: { revision } }),
  ) as Promise<PlantState>;
}
