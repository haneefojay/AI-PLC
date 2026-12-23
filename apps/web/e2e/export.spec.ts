import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

import exportFiles from "./fixtures/runs/exports.json";
import failedRun from "./fixtures/runs/failed-run.json";
import { apiError, mockSignedOut } from "./fixtures/session";
import { mockWorkspace, open, typeAtStart } from "./fixtures/workspace";

// Export (frontend roadmap F8, design spec §17) against the mocked API of the workspace. What
// `export.v1` says and both files are recorded from the real API.

const REPORT = `/reports/${failedRun.id}`;
const RUN = `/runs/${failedRun.id}`;
const { described, files } = exportFiles;
const dialog = (page: Page) => page.getByRole("dialog", { name: "Export v2" });
const exportButton = (page: Page) => page.getByRole("button", { name: "Export", exact: true });

/** Presses a download button and returns the file that the browser saved. */
async function save(page: Page, name: string) {
  const started = page.waitForEvent("download");
  await dialog(page)
    .getByRole("button", { name: `Download ${name}` })
    .click();
  const download = await started;
  return {
    name: download.suggestedFilename(),
    text: await readFile(await download.path(), "utf8"),
  };
}

async function openFromDraft(page: Page) {
  await page.getByRole("button", { name: "More editor actions" }).click();
  await page.getByRole("menuitem", { name: "Export v2…" }).click();
}

const PLACES: Record<string, (page: Page) => Promise<void>> = {
  "the report": async (page) => {
    await page.goto(REPORT);
    await exportButton(page).click();
  },
  "the run": async (page) => {
    await open(page, RUN);
    await exportButton(page).click();
  },
  "the draft": async (page) => {
    await open(page);
    await openFromDraft(page);
  },
};

for (const [place, openDialog] of Object.entries(PLACES)) {
  test(`both files can be saved from ${place}, with the status shown first`, async ({ page }) => {
    const api = await mockWorkspace(page);
    await openDialog(page);
    const status = dialog(page).getByRole("region", { name: "Verification" });
    await expect(status).toContainText("Failed");
    await expect(status).toContainText("Level 3: Reference plant");
    await expect(status).toContainText("Draft — requires engineer review");
    await expect(status).toContainText(described.verification.summary);
    expect(api.calls.exports).toEqual([]); // nothing is saved before it is asked for

    expect(await save(page, "Structured Text")).toEqual({
      name: described.formats[0].filename,
      text: files.st.body,
    });
    expect(await save(page, "PLCopen XML")).toEqual({
      name: described.formats[1].filename,
      text: files["plcopen-xml"].body,
    });
    await expect(dialog(page).getByText(/^Downloaded /)).toHaveCount(2);
    expect(api.calls.exports).toEqual(["st", "plcopen-xml"]);
  });
}

test("a read-only version exports itself", async ({ page }) => {
  await mockWorkspace(page);
  await open(page);
  await page
    .getByRole("list", { name: "Program versions" })
    .getByRole("button", { name: /v1/ })
    .click();
  await exportButton(page).click();
  await expect(page.getByRole("dialog", { name: "Export v1" })).toContainText(
    described.verification.summary,
  );
});

for (const width of [1440, 1024]) {
  test(`the bars with Export cut nothing off at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockWorkspace(page, { ladder: true, scriptedProgram: true });
    await open(page);
    await page
      .getByRole("list", { name: "Program versions" })
      .getByRole("button", { name: /v2/ })
      .click();
    for (const name of ["Export", "Back to your draft", "Open v2 to edit"])
      await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
    await open(page, RUN);
    await expect(exportButton(page)).toBeInViewport({ ratio: 1 });
    for (const tab of ["Report", "Ladder", "Program v2"])
      await expect(page.getByRole("tab", { name: tab })).toBeInViewport({ ratio: 1 });
  });
}

test("a draft that is in no version cannot be exported, and the menu says why", async ({
  page,
}) => {
  await mockWorkspace(page);
  await open(page);
  await typeAtStart(page, "(* mine *) ");
  await page.getByRole("button", { name: "More editor actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Export: save a version first" })).toBeDisabled();
});

test("a run without a program offers no export", async ({ page }) => {
  await mockWorkspace(page, { exhausted: true });
  await page.goto(REPORT);
  await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
  await expect(exportButton(page)).toHaveCount(0);
});

test("the keyboard is enough, and gets its place back", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto(REPORT);
  await exportButton(page).focus();
  await page.keyboard.press("Enter");
  const st = dialog(page).getByRole("button", { name: "Download Structured Text" });
  await expect(st).toBeVisible();
  for (let i = 0; i < 6 && !(await st.evaluate((el) => el === document.activeElement)); i += 1)
    await page.keyboard.press("Tab");
  await expect(st).toBeFocused();
  const started = page.waitForEvent("download");
  await page.keyboard.press("Enter");
  expect((await started).suggestedFilename()).toBe(described.formats[0].filename);
  await expect(st).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(exportButton(page)).toBeFocused();

  // From the menu of the draft, whose item is gone by then.
  await open(page);
  await openFromDraft(page);
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "More editor actions" })).toBeFocused();
});

test("an expired session goes to sign-in instead of saving a file", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto(REPORT);
  await exportButton(page).click();
  await expect(dialog(page).getByRole("listitem")).toHaveCount(2);
  await mockSignedOut(page);
  await page.route("**/api/v1/programs/*/export?*", (route) =>
    route.fulfill(apiError(401, "unauthorized", "Sign in to continue.")),
  );
  await dialog(page).getByRole("button", { name: "Download PLCopen XML" }).click();
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(REPORT)}&reason=expired`);
});

for (const colorScheme of ["light", "dark"] as const) {
  for (const width of [1440, 1024, 390]) {
    test(`fits a window of ${width} px, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width, height: 800 });
      const [st, xml] = described.formats;
      await mockWorkspace(page, {
        ladder: true,
        exports: {
          scripted: true,
          formats: [
            st as never,
            {
              ...xml,
              available: false,
              reasons: Array.from({ length: 12 }, (_, i) => ({
                code: "direct_address",
                message: "The logic uses the address %IX0.0 where a variable is needed.",
                line: i + 12,
              })),
            } as never,
          ],
        },
      });
      await page.goto(REPORT);
      await exportButton(page).click();
      const box = (await dialog(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(800);
      expect(
        await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
      const last = dialog(page).getByText("Line 23:", { exact: false });
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      await expect(dialog(page)).toContainText("The ladder is not in them.");
      await expect(dialog(page).getByRole("button", { name: /^Download/ })).toHaveCount(1);
    });
  }
}
