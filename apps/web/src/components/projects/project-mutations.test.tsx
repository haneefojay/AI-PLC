import type { Project } from "@aiplc/ts-contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { projectKey } from "@/lib/api/projects";

import { useUpdateProject } from "./project-mutations";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

const project: Project = {
  id: "p1",
  organization_id: "o1",
  name: "Aeration basin",
  description: null,
  created_by_user_id: "u1",
  created_at: "2026-12-10T09:00:00Z",
  updated_at: "2026-12-10T09:00:00Z",
  archived_at: null,
};

const listKey = ["projects", "list", "o1", "active", ""];

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(listKey, {
    pages: [{ items: [project], next_cursor: null }],
    pageParams: [null],
  });
  client.setQueryData(projectKey("p1"), project);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useUpdateProject(), { wrapper });
  return { client, result };
}

const listName = (client: QueryClient) =>
  (client.getQueryData(listKey) as { pages: { items: Project[] }[] }).pages[0]!.items[0]!.name;

afterEach(() => vi.unstubAllGlobals());

describe("useUpdateProject", () => {
  it("shows the new name at once and rolls it back when the API refuses", async () => {
    let refuse: (r: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => (refuse = resolve))),
    );
    const { client, result } = setup();

    act(() => result.current.mutate({ id: "p1", name: "Aeration basin 2" }));
    await waitFor(() => expect(listName(client)).toBe("Aeration basin 2"));
    expect(client.getQueryData<Project>(projectKey("p1"))?.name).toBe("Aeration basin 2");

    refuse(
      Response.json(
        {
          error: {
            code: "conflict",
            message: "The project is archived.",
            retryable: false,
            request_id: "r",
          },
        },
        { status: 409 },
      ),
    );
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(listName(client)).toBe("Aeration basin");
    expect(client.getQueryData<Project>(projectKey("p1"))?.name).toBe("Aeration basin");
  });

  it("keeps the API's answer on success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ ...project, name: "Aeration basin 2", updated_at: "x" })),
    );
    const { client, result } = setup();
    await act(() => result.current.mutateAsync({ id: "p1", name: "Aeration basin 2" }));
    expect(client.getQueryData<Project>(projectKey("p1"))?.updated_at).toBe("x");
  });
});
