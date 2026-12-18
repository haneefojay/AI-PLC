import { expect, type Page } from "@playwright/test";

import { SEED_PASSWORD, signInAsSeedUser, test } from "./fixtures/auth";

// The playground against the real compiler (roadmap P1: diagnostics come from STruC++, never a
// client-side guess). Runs only when AIPLC_API_URL names a running API with the compiler image,
// and the web build proxies /api to it (AIPLC_API_ORIGIN at build time, default
// http://localhost:8000). The API must trust the test origin
// (AIPLC_TRUSTED_ORIGINS='["http://localhost:3100"]'); compiles need a session, so the specs sign
// in as the seed user (AIPLC_SEED_PASSWORD, fixtures/auth.ts).
//
//   AIPLC_API_URL=http://localhost:8000 AIPLC_SEED_PASSWORD=... pnpm test:e2e playground.live

const API_URL = process.env.AIPLC_API_URL;
test.skip(!API_URL, "AIPLC_API_URL is not set: no real compiler to test against");
test.skip(!SEED_PASSWORD, "AIPLC_SEED_PASSWORD is not set: no seed user");
// Real compiles take about 2 s each and share one rate limit: run these one at a time.
test.describe.configure({ mode: "serial", timeout: 90_000 });

const EXAMPLES = [
  ["motor_start_stop", "Motor start/stop latch"],
  ["tank_fill", "Tank fill with interlocks"],
  ["aeration_timer", "Timed aeration"],
  ["batch_counter", "Batch counter"],
  ["sbr_sequence", "SBR sequence"],
] as const;

const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Editor" });
const statusBar = (page: Page) => page.getByRole("contentinfo", { name: "Status" });

async function editCopy(page: Page, title: string) {
  await page.goto("/playground");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page
    .getByRole("button", { name: new RegExp(title) })
    .first()
    .click();
  await page.getByRole("button", { name: "Edit a copy" }).click();
  await expect(page.locator(".monaco-editor .view-lines").first()).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await signInAsSeedUser(page);
  const info = await page.request.get("/api/v1/toolchain/info");
  expect(info.ok(), "GET /api/v1/toolchain/info").toBeTruthy();
});

test("a typed error is marked on its line with the compiler's message, and clears when fixed", async ({
  page,
}) => {
  await editCopy(page, "Tank fill with interlocks");
  const editor = page.locator(".monaco-editor").first();

  // Append a program that uses an undeclared variable on line 20.
  await editor.locator(".view-lines").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\nPROGRAM extra\n  ghost := 1;\nEND_PROGRAM\n");
  await page.keyboard.press("ControlOrMeta+B");

  await expect(toolbar(page).getByText("1 error")).toBeVisible({ timeout: 30_000 });
  const option = page.getByRole("listbox", { name: /Problems/ }).getByRole("option");
  await expect(option).toHaveCount(1);
  await expect(option).toContainText("Ln 20, Col 3");
  const message = (await option.locator(".font-mono").first().innerText()).trim();
  expect(message).toMatch(/ghost/i);
  // The same text, unchanged, at the end of line 20, with the gutter marker on that line.
  await expect(editor.getByText(message, { exact: true })).toBeVisible();
  const glyph = await editor.locator(".st-glyph-error").first().boundingBox();
  const line20 = await editor.locator(".line-numbers", { hasText: /^20$/ }).first().boundingBox();
  expect(Math.abs(glyph!.y - line20!.y)).toBeLessThan(2);

  // Remove the appended lines (18 to 22) and compile again: the markers clear.
  await editor.locator(".view-lines").click();
  await page.keyboard.press("ControlOrMeta+End");
  for (let i = 0; i < 4; i += 1) await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Delete");
  await page.keyboard.press("F7");
  await expect(toolbar(page).getByText("Compiled · 0 problems")).toBeVisible({ timeout: 30_000 });
  await expect(editor.locator(".st-glyph-error")).toHaveCount(0);
  await expect(page.getByTestId("problems-clean")).toContainText("No problems.");
});

test("a syntax error is marked on the right line and clears on undo (P1)", async ({ page }) => {
  await editCopy(page, "Tank fill with interlocks");
  const editor = page.locator(".monaco-editor").first();

  // Delete the semicolon that ends line 15 ("t_dry_run(…);"): the parser stops at line 16.
  await editor.locator(".view-lines").click();
  await page.keyboard.press("ControlOrMeta+Home");
  for (let i = 0; i < 14; i += 1) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("F7");

  await expect(toolbar(page).getByText("1 error")).toBeVisible({ timeout: 30_000 });
  const option = page.getByRole("listbox", { name: /Problems/ }).getByRole("option");
  await expect(option).toHaveCount(1);
  await expect(option).toContainText("Ln 16, Col 3");
  const message = (await option.locator(".font-mono").first().innerText()).trim();
  expect(message).toMatch(/Semicolon/);
  await expect(editor.getByText(message, { exact: true })).toBeVisible();
  const glyph = await editor.locator(".st-glyph-error").first().boundingBox();
  const line16 = await editor.locator(".line-numbers", { hasText: /^16$/ }).first().boundingBox();
  expect(Math.abs(glyph!.y - line16!.y)).toBeLessThan(2);

  await editor.locator(".view-lines").click();
  await page.keyboard.press("ControlOrMeta+Z");
  await page.keyboard.press("F7");
  await expect(toolbar(page).getByText("Compiled · 0 problems")).toBeVisible({ timeout: 30_000 });
  await expect(editor.locator(".st-glyph-error")).toHaveCount(0);
});

for (const [id, title] of EXAMPLES) {
  test(`the ${id} example compiles clean`, async ({ page }) => {
    await editCopy(page, title);
    await toolbar(page)
      .getByRole("button", { name: /^Compile/ })
      .click();
    await expect(toolbar(page).getByText("Compiled · 0 problems")).toBeVisible({
      timeout: 30_000,
    });
    await expect(statusBar(page)).toContainText(/Compiled \d\d:\d\d:\d\d/);
  });
}
