import type { Project, ProjectStatus } from "@aiplc/ts-contracts";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";

/**
 * `projects.v1` (docs/specs/projects.md). Every endpoint works in the session's active
 * organisation, so list keys carry its id: switching organisation never shows another one's list.
 */

export const projectsKey = ["projects"] as const;

export interface ProjectFilter {
  status: ProjectStatus;
  q: string;
}

export function projectListQuery(organizationId: string | null, filter: ProjectFilter) {
  const q = filter.q.trim();
  return infiniteQueryOptions({
    queryKey: [...projectsKey, "list", organizationId, filter.status, q] as const,
    queryFn: ({ signal, pageParam }) =>
      unwrap(
        api.GET("/v1/projects", {
          params: {
            query: {
              status: filter.status,
              q: q || undefined,
              limit: 50,
              cursor: pageParam ?? undefined,
            },
          },
          signal,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export const projectKey = (projectId: string) => [...projectsKey, "detail", projectId] as const;

export function projectQuery(projectId: string) {
  return queryOptions({
    queryKey: projectKey(projectId),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/projects/{project_id}", {
          params: { path: { project_id: projectId } },
          signal,
        }),
      ),
  });
}

export function createProject(body: { name: string; description: string | null }) {
  return unwrap(api.POST("/v1/projects", { body }));
}

export function updateProject(
  projectId: string,
  body: { name?: string; description?: string | null },
): Promise<Project> {
  return unwrap(
    api.PATCH("/v1/projects/{project_id}", { params: { path: { project_id: projectId } }, body }),
  );
}

export function archiveProject(projectId: string): Promise<Project> {
  return unwrap(
    api.POST("/v1/projects/{project_id}/archive", {
      params: { path: { project_id: projectId } },
    }),
  );
}

export function restoreProject(projectId: string): Promise<Project> {
  return unwrap(
    api.POST("/v1/projects/{project_id}/restore", {
      params: { path: { project_id: projectId } },
    }),
  );
}
