import { expect, test } from "@playwright/test";

import { apiError, mockSignedIn, ORG_ID, USER_ID } from "./fixtures/session";

// The projects workspace (design spec §12.6, §12.7) against a mocked API. projects.live.spec.ts
// covers the same screens against the real API, including another user's project.

const path = (pathname: string) => (url: URL) => url.pathname === pathname;

function project(id: string, name: string, archived = false) {
  return {
    id,
    organization_id: ORG_ID,
    name,
    description: `Control logic for the ${name.toLowerCase()}.`,
    created_by_user_id: USER_ID,
    created_at: "2026-12-10T09:00:00Z",
    updated_at: "2026-12-17T15:30:00Z",
    archived_at: archived ? "2026-12-17T16:00:00Z" : null,
  };
}

test("a new user sees an empty workspace with one way forward", async ({ page }) => {
  await mockSignedIn(page);
  await page.route(path("/api/v1/projects"), (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.goto("/projects");
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
  await expect(page.getByText("No projects yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "New project" }).first()).toBeEnabled();
});

test("the list shows active projects and filters archived ones", async ({ page }) => {
  await mockSignedIn(page);
  await page.route(path("/api/v1/projects"), (route) => {
    const status = new URL(route.request().url()).searchParams.get("status");
    const items =
      status === "archived"
        ? [project("p3", "Old clarifier", true)]
        : [project("p1", "Aeration basin"), project("p2", "Inlet pumping station")];
    return route.fulfill({ json: { items, next_cursor: null } });
  });
  await page.goto("/projects");
  const table = page.getByRole("table", { name: "Projects" });
  await expect(table.getByRole("link", { name: "Aeration basin" })).toBeVisible();
  await expect(table.getByRole("link", { name: "Inlet pumping station" })).toBeVisible();

  await page.getByRole("button", { name: "Archived", exact: true }).click();
  await expect(page).toHaveURL(/status=archived/);
  await expect(table.getByRole("link", { name: "Old clarifier" })).toBeVisible();
  await expect(table.getByRole("link", { name: "Aeration basin" })).toHaveCount(0);
});

test("a project that is not yours shows the not-found screen", async ({ page }) => {
  await mockSignedIn(page);
  await page.route(path("/api/v1/projects/7a4c2e10-0000-4000-8000-000000000001"), (route) =>
    route.fulfill(apiError(404, "not_found", "Project not found.")),
  );
  await page.goto("/projects/7a4c2e10-0000-4000-8000-000000000001");
  await expect(page.getByRole("heading", { name: "Project not found" })).toBeVisible();
  await page.getByRole("link", { name: "Back to projects" }).click();
  await expect(page).toHaveURL(/\/projects$/);
});
