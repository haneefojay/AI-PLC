import type { Schemas, Target } from "@aiplc/ts-contracts";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { api, unwrap } from "./client";

export const rigKey = ["rig"] as const;
export const siteQuery = (org: string) =>
  queryOptions({
    queryKey: [...rigKey, org, "site"],
    queryFn: ({ signal }) => unwrap(api.GET("/v1/site", { signal })),
    refetchInterval: 15000,
  });

export const targetQuery = (org: string) =>
  infiniteQueryOptions({
    queryKey: [...rigKey, org, "targets"],
    queryFn: ({ pageParam, signal }) =>
      unwrap(api.GET("/v1/targets", { params: { query: { cursor: pageParam } }, signal })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor,
  });

export const statusQuery = (org: string, id: string) =>
  queryOptions({
    queryKey: [...rigKey, org, "status", id],
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/targets/{target_id}/status", { params: { path: { target_id: id } }, signal }),
      ),
    refetchInterval: 5000,
    retry: false,
  });

export const listQuery = (org: string, project?: string, target?: string) =>
  infiniteQueryOptions({
    queryKey: [...rigKey, org, "list", project, target],
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        api.GET("/v1/deployments", {
          params: { query: { cursor: pageParam, project_id: project, target_id: target } },
          signal,
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor,
    refetchInterval: 5000,
  });

const pathFor = (deployment_id: string) => ({ path: { deployment_id } });
export const deploymentQuery = (org: string, id: string) =>
  queryOptions({
    queryKey: [...rigKey, org, "deployment", id],
    queryFn: ({ signal }) =>
      unwrap(api.GET("/v1/deployments/{deployment_id}", { params: pathFor(id), signal })),
    enabled: !!id,
    refetchInterval: (query) => (query.state.data?.stop_state === "requested" ? 1000 : 5000),
    retry: false,
  });

export const auditQuery = (org: string, entity: "target" | "deployment") =>
  infiniteQueryOptions({
    queryKey: [...rigKey, org, "audit", entity],
    queryFn: ({ pageParam, signal }) =>
      unwrap(api.GET("/v1/audit", { params: { query: { entity, cursor: pageParam } }, signal })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor,
    refetchInterval: 10000,
  });

export function saveProfile(profile: Target["profile"], id?: string) {
  return id
    ? unwrap(
        api.POST("/v1/targets/{target_id}/versions", {
          params: { path: { target_id: id } },
          body: { profile },
        }),
      )
    : unwrap(api.POST("/v1/targets", { body: { profile } }));
}
export const requestDeployment = (run_id: string, target_id: string) =>
  unwrap(api.POST("/v1/deployments", { body: { run_id, target_id } }));
export const reviewDeployment = (id: string) =>
  unwrap(api.POST("/v1/deployments/{deployment_id}/approval-token", { params: pathFor(id) }));
export const approveDeployment = (id: string, body: Schemas["ApproveIn"]) =>
  unwrap(api.POST("/v1/deployments/{deployment_id}/approve", { params: pathFor(id), body }));
export const stopDeployment = (id: string) =>
  unwrap(api.POST("/v1/deployments/{deployment_id}/stop", { params: pathFor(id) }));
