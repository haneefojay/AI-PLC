"use client";

import type { Project, ProjectPage } from "@aiplc/ts-contracts";
import {
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";

import { isApiError } from "@/lib/api/errors";
import {
  archiveProject,
  projectKey,
  projectsKey,
  restoreProject,
  updateProject,
} from "@/lib/api/projects";

type ListData = InfiniteData<ProjectPage, unknown>;
const listsKey = [...projectsKey, "list"] as const;

function patchLists(queryClient: QueryClient, id: string, patch: (p: Project) => Project) {
  queryClient.setQueriesData<ListData>({ queryKey: listsKey }, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((p) => (p.id === id ? patch(p) : p)),
          })),
        }
      : data,
  );
  queryClient.setQueryData<Project>(projectKey(id), (p) => (p ? patch(p) : p));
}

function failureText(error: unknown): string {
  if (isApiError(error) && error.code === "conflict") {
    return "This project is archived. Restore it to edit.";
  }
  if (isApiError(error)) return error.message;
  return "Something went wrong. Try again.";
}

/**
 * Rename or edit the description with an optimistic update: the new value shows at once and is
 * rolled back if the API refuses it (frontend roadmap F3, design spec §12.6).
 */
export function useUpdateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; description?: string | null }) =>
      updateProject(id, body),
    onMutate: async ({ id, ...body }) => {
      await queryClient.cancelQueries({ queryKey: projectsKey });
      const lists = queryClient.getQueriesData<ListData>({ queryKey: listsKey });
      const detail = queryClient.getQueryData<Project>(projectKey(id));
      patchLists(queryClient, id, (p) => ({ ...p, ...body }));
      return { lists, detail };
    },
    onError: (error, { id }, context) => {
      context?.lists.forEach(([key, data]) => queryClient.setQueryData(key, data));
      if (context?.detail) queryClient.setQueryData(projectKey(id), context.detail);
      toast.error("Could not save the change", { description: failureText(error) });
    },
    onSuccess: (project) => patchLists(queryClient, project.id, () => project),
    onSettled: () => queryClient.invalidateQueries({ queryKey: listsKey }),
  });
}

/** Archive (no confirmation: nothing is deleted) with an Undo in the toast. */
export function useArchiveProject() {
  const queryClient = useQueryClient();
  const restore = useRestoreProject({ quiet: true });
  return useMutation({
    mutationFn: (project: Project) => archiveProject(project.id),
    onSuccess: (project) => {
      queryClient.setQueryData(projectKey(project.id), project);
      void queryClient.invalidateQueries({ queryKey: listsKey });
      toast(`Archived “${project.name}”`, {
        description: "Archived projects are read-only. Find them under Archived.",
        action: { label: "Undo", onClick: () => restore.mutate(project) },
      });
    },
    onError: (error) =>
      toast.error("Could not archive the project", { description: failureText(error) }),
  });
}

export function useRestoreProject({ quiet = false }: { quiet?: boolean } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (project: Project) => restoreProject(project.id),
    onSuccess: (project) => {
      queryClient.setQueryData(projectKey(project.id), project);
      void queryClient.invalidateQueries({ queryKey: listsKey });
      if (!quiet) toast(`Restored “${project.name}”`);
    },
    onError: (error) =>
      toast.error("Could not restore the project", { description: failureText(error) }),
  });
}
