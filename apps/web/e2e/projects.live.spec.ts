import type { Page } from "@playwright/test";

import {
  API_URL,
  expect,
  newVerifiedUser,
  SEED_PASSWORD,
  signIn,
  signInAsSeedUser,
  test,
} from "./fixtures/auth";

// Roadmap P3, second half: create, rename and archive a project as one user; another user gets
// the not-found screen for it (tenancy answers 404, organizations.md). One registration per run.

test.skip(!API_URL, "AIPLC_API_URL is not set: no API to test against");
test.skip(!SEED_PASSWORD, "AIPLC_SEED_PASSWORD is not set: no seed user");
test.setTimeout(90_000);

/** The project's actions live in its breadcrumb menu (design spec §13.1). */
async function projectMenu(page: Page, project: string, action: string) {
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("button", { name: new RegExp(project) })
    .click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

test("create, rename and archive a project; another user cannot see it", async ({
  page,
  browser,
}) => {
  const owner = await newVerifiedUser(page.request, "projects");
  await signIn(page, owner.email, owner.password);

  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByLabel("Name").fill("Inlet pumping station");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = new URL(page.url()).pathname;
  await expect(
    page.getByRole("heading", { level: 1, name: "Inlet pumping station" }),
  ).toBeAttached(); // the workspace's title is for screen readers; the breadcrumb shows it

  await projectMenu(page, "Inlet pumping station", "Rename…");
  const rename = page.getByRole("dialog", { name: "Rename the project" });
  const name = rename.getByRole("textbox");
  await name.fill("Inlet pumping station 2");
  await name.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Inlet pumping station 2" }),
  ).toBeAttached();
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "Inlet pumping station 2" }),
  ).toBeAttached();

  await projectMenu(page, "Inlet pumping station 2", "Archive");
  await expect(
    page.getByText("Archived projects are read-only. Restore it to edit or run."),
  ).toBeVisible();
  await page.goto("/projects?status=archived");
  await expect(page.getByRole("link", { name: "Inlet pumping station 2" })).toBeVisible();

  // Someone else, signed in in another browser, gets the not-found screen.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signInAsSeedUser(otherPage);
  await otherPage.goto(projectUrl);
  await expect(
    otherPage.getByRole("heading", { level: 1, name: "Project not found" }),
  ).toBeVisible();
  const direct = await otherPage.request.get(`/api/v1${projectUrl}`);
  expect(direct.status()).toBe(404);
  await other.close();
});
