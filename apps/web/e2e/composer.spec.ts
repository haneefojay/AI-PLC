import { expect, test, type Page } from "@playwright/test";

import catalogue from "../../../schemas/plant.schema.json";
import sorter from "./fixtures/plants/sorter.json";
import { apiError } from "./fixtures/session";
import { expectNoSidewaysOverflow, mockWorkspace, open, PROJECT, TS } from "./fixtures/workspace";

const specId = "01a2b22b-b50b-7116-b887-3425d9dde1b4";
const spec = {
  revision: 2,
  draft: sorter.spec,
  plant_id: null,
  messages: [],
  versions: [{ id: specId, spec: sorter.spec, plant_id: null, created_at: TS }],
};
const draft = {
  revision: 2,
  status: "draft",
  spec_version_id: specId,
  detail: sorter.detail,
  components: sorter.components,
};
const path = `**/api/v1/projects/${PROJECT}/plant`;
const verify = (page: Page) => page.getByRole("button", { name: "Confirm and verify" });
const period = (page: Page) => page.getByRole("spinbutton", { name: /BELT Period/ });

async function setup(page: Page, options = {}) {
  const server = await mockWorkspace(page, { empty: true, spec, ...options });
  await page.route("**/api/v1/plant-components", (r) => r.fulfill({ json: catalogue }));
  await page.route(path, (r) => r.fulfill({ json: draft }));
  return server;
}
async function choose(page: Page) {
  await open(page);
  await page.getByRole("combobox", { name: "Plant" }).click();
  await page.getByRole("option", { name: "Compose a plant" }).click();
}

test("review is keyboard accessible in both themes and read-only on phones", async ({ page }) => {
  await setup(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await choose(page);
  await expect(period(page)).toHaveValue("2");
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: width === 1440 ? "light" : "dark" });
    await period(page).focus();
    await expect(period(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("spinbutton", { name: /GATE Feedback delay/ })).toBeFocused();
    await expectNoSidewaysOverflow(page);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText("Plant · level 2", { exact: true }).click();
  await expect(page.getByRole("region", { name: "Plant proposal" })).toContainText(
    "Sort detected items",
  );
  await expect(verify(page)).not.toBeVisible();
  await expect(period(page)).not.toBeVisible();
  await expectNoSidewaysOverflow(page);
});

test("reload a concurrent first proposal before reviewing it", async ({ page }) => {
  const api = await setup(page);
  let proposed = false;
  await page.route(path, (r) =>
    r.fulfill({ json: proposed ? draft : { revision: 0, status: "empty" } }),
  );
  await page.route(path + "/propose", (r) => {
    proposed = true;
    return r.fulfill(apiError(409, "conflict", "Review the current proposal."));
  });
  await choose(page);
  const propose = page.getByRole("button", { name: "Propose plant", exact: true });
  await propose.click();
  await expect(page.getByText("The plant changed elsewhere")).toBeVisible();
  await expect(propose).toBeDisabled();
  await page.getByRole("button", { name: "Reload plant" }).click();
  await expect(period(page)).toHaveValue("2");
  await expect(verify(page)).toBeEnabled();
  expect(api.calls.runs).toHaveLength(0);
});

test("a stale edit needs an explicit reload and cannot start verification", async ({ page }) => {
  const api = await setup(page);
  let stale = false;
  await page.route(path, (r) => {
    if (r.request().method() === "PATCH") {
      stale = true;
      return r.fulfill(apiError(409, "conflict", "Reload the current plant."));
    }
    return r.fulfill({ json: { ...draft, revision: stale ? 3 : 2 } });
  });
  await choose(page);
  await period(page).fill("1.7");
  await expect(page.getByText("The plant changed elsewhere")).toBeVisible();
  await expect(verify(page)).toBeDisabled();
  await page.keyboard.press("Control+Shift+Enter");
  expect(api.calls.runs).toHaveLength(0);
  await page.getByRole("button", { name: "Discard edits and reload plant" }).click();
  await expect(period(page)).toHaveValue("2");
  await expect(verify(page)).toBeEnabled();
});

test("retrying a failed proposal and recovering when the run is refused", async ({ page }) => {
  const api = await setup(page, { refuseRun: apiError(503, "unavailable", "Please try later.") });
  let proposed = false;
  let locks = 0;
  await page.route(path, (r) =>
    r.fulfill({
      json: proposed ? draft : { status: "failed", revision: 1, spec_version_id: specId },
    }),
  );
  await page.route(path + "/propose", (r) => {
    expect(r.request().postDataJSON()).toEqual({ revision: 1, spec_version_id: specId });
    proposed = true;
    return r.fulfill({
      status: 202,
      json: { status: "proposing", revision: 2, spec_version_id: specId },
    });
  });
  await page.route(path + "/confirm", (r) => {
    locks++;
    expect(r.request().postDataJSON()).toEqual({ revision: 2 });
    return r.fulfill({ json: { ...draft, revision: 3, status: "confirmed" } });
  });
  await choose(page);
  await page.getByRole("button", { name: "Retry proposal" }).click();
  await expect(page.getByText(/Proposing a plant from/)).toBeVisible();
  await verify(page).click();
  const retry = page.getByRole("button", { name: "Generate and verify", exact: true });
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect.poll(() => api.calls.runs.length).toBe(2);
  expect(locks).toBe(1);
  await expect(period(page)).toHaveCount(0);
});

test("cannot confirm when the server denies access", async ({ page }) => {
  await setup(page);
  await page.route(path, (r) => r.fulfill(apiError(404, "not_found", "Project unavailable.")));
  await choose(page);
  await expect(page.getByText("Project unavailable.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Propose plant", exact: true })).toBeDisabled();
});

test("serialize overlapping edits, then save the last change before locking once", async ({
  page,
}) => {
  const api = await setup(page, { refuseRun: apiError(503, "unavailable", "Retry later.") });
  const writes: string[] = [];
  let release!: () => void;
  const first = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(path, async (r) => {
    if (r.request().method() !== "PATCH") return r.fulfill({ json: draft });
    const { revision, components } = r.request().postDataJSON();
    writes.push(`save ${revision} ${components[0].params.period_s}`);
    if (revision === 2) await first;
    const detail = structuredClone(draft.detail);
    detail.definition.components[0].params.period_s = components[0].params.period_s;
    return r.fulfill({ json: { ...draft, revision: revision + 1, components, detail } });
  });
  await page.route(path + "/confirm", (r) => {
    writes.push(`lock ${r.request().postDataJSON().revision}`);
    return r.fulfill({ json: { ...draft, status: "confirmed", revision: 5 } });
  });
  await choose(page);
  await period(page).fill("1.7");
  await expect.poll(() => writes.length).toBe(1);
  await period(page).fill("1.5");
  await expect(verify(page)).toBeDisabled();
  release();
  await expect(verify(page)).toBeEnabled();
  await expect(period(page)).toHaveValue("1.5");
  await page.keyboard.press("Control+Shift+Enter");
  await page.keyboard.press("Control+Shift+Enter");
  await expect.poll(() => api.calls.runs.length).toBe(1);
  expect(writes).toEqual(["save 2 1.7", "save 3 1.5", "lock 4"]);
});

test("keep unsaved input through a server refusal and a disconnect", async ({ page }) => {
  const api = await setup(page);
  await page.route(path, (r) =>
    r.request().method() === "PATCH"
      ? r.fulfill(apiError(422, "validation_error", "Invalid component parameters."))
      : r.fulfill({ json: draft }),
  );
  await choose(page);
  await period(page).fill("3.5");
  await expect(page.getByText("Invalid component parameters.")).toBeVisible();
  await expect(period(page)).toHaveValue("3.5");
  await expect(verify(page)).toBeDisabled();
  await page.context().setOffline(true);
  await expect(page.getByText(/Offline · Changes/)).toBeVisible();
  await period(page).fill("1.4");
  await expect(verify(page)).toBeDisabled();
  expect(api.calls.runs).toHaveLength(0);
});

test("an older model cannot verify a newer specification", async ({ page }) => {
  const api = await setup(page);
  await page.route(path, (r) =>
    r.fulfill({ json: { ...draft, spec_version_id: "previous", status: "confirmed" } }),
  );
  await choose(page);
  await expect(page.getByText(/belongs to an earlier specification/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Propose plant", exact: true })).toBeEnabled();
  await expect(verify(page)).toHaveCount(0);
  await expect(page.locator('[data-stage="generate"]')).toHaveAttribute("aria-disabled", "true");
  expect(api.calls.runs).toHaveLength(0);
});
