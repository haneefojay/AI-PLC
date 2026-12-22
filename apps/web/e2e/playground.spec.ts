import { expect, test, type Page, type Route } from "@playwright/test";

import clean from "./fixtures/compile/clean.json";
import eof from "./fixtures/compile/eof.json";
import mixed from "./fixtures/compile/mixed.json";
import rateLimited from "./fixtures/compile/rate-limited.json";
import timeout from "./fixtures/compile/timeout.json";
import tooLarge from "./fixtures/compile/too-large.json";
import unavailable from "./fixtures/compile/unavailable.json";
import warning from "./fixtures/compile/warning.json";
import { mockSignedIn } from "./fixtures/session";
import toolchainInfo from "./fixtures/toolchain-info.json";

// Every compile state of the playground (design spec §6), driven by responses recorded from the
// real API (e2e/fixtures/compile). playground.live.spec.ts covers the real compiler itself.

const STORAGE_KEY = "zoralogic-playground";
const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers": "X-Request-ID, Retry-After",
};

type Result = { response: unknown };
type Failure = { status: number; headers: Record<string, string>; body: unknown };
type Reply = Result | Failure | ((route: Route) => Promise<void>);

/** Answer the API from fixtures; compile replies are used in order, the last one repeats. */
async function mockApi(page: Page, replies: Reply[]) {
  const compiled: string[] = [];
  await mockSignedIn(page); // the playground needs a session (F3)
  await page.route("**/health", (route) =>
    route.fulfill({ json: { status: "ok", version: "0.1.0" } }),
  );
  await page.route("**/v1/toolchain/info", (route) => route.fulfill({ json: toolchainInfo }));
  await page.route("**/v1/toolchain/compile", async (route) => {
    compiled.push((route.request().postDataJSON() as { source: string }).source);
    const reply = replies[Math.min(compiled.length - 1, replies.length - 1)]!;
    if (typeof reply === "function") return reply(route);
    if ("response" in reply) return route.fulfill({ json: reply.response });
    return route.fulfill({
      status: reply.status,
      headers: { ...reply.headers, ...CORS_HEADERS },
      json: reply.body,
    });
  });
  return compiled;
}

/** Start with a scratch file open (only on the first load, so a reload keeps edits). */
async function seedScratch(page: Page, source: string, fileName = "tank_fill.st") {
  await page.addInitScript(
    ([key, value]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
    },
    [
      STORAGE_KEY,
      JSON.stringify({
        open: { kind: "scratch" },
        scratch: { id: "e2e", fileName, source, baseExampleId: "tank_fill" },
      }),
    ] as const,
  );
}

async function openPlayground(page: Page) {
  await page.goto("/playground");
  await expect(page.locator(".monaco-editor .view-lines").first()).toBeVisible();
}

const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Editor" });
const statusBar = (page: Page) => page.getByRole("contentinfo", { name: "Status" });
const problems = (page: Page) => page.locator('[data-slot="problems-list"]');

/** The vertical position of a line number in the gutter, to check a marker's line. */
async function lineTop(page: Page, line: number) {
  const box = await page
    .locator(".monaco-editor .line-numbers", { hasText: new RegExp(`^${line}$`) })
    .first()
    .boundingBox();
  return box!.y;
}

test.describe("playground", () => {
  test("starts empty and opens examples read-only, without compiling them", async ({ page }) => {
    const compiled = await mockApi(page, [clean]);
    await page.goto("/playground");
    await expect(page.getByRole("button", { name: "Start from blank" })).toBeVisible();
    await expect(statusBar(page)).toContainText("Not compiled");

    await page
      .getByRole("button", { name: /Tank fill with interlocks/ })
      .first()
      .click();
    await expect(toolbar(page).getByText("Read-only")).toBeVisible();
    await expect(page.getByText(/Examples are read-only and are not compiled/)).toBeVisible();
    await expect(problems(page)).toContainText("Examples are not compiled until you edit a copy.");
    await page.keyboard.press("F7");
    expect(compiled).toHaveLength(0);

    await page.getByRole("button", { name: "Edit a copy" }).click();
    await expect(toolbar(page).getByRole("button", { name: /^Compile/ })).toBeEnabled();
    await expect(problems(page)).toContainText("Not compiled yet.");
  });

  test("shows compiler errors on their lines and in the problems list", async ({ page }) => {
    await mockApi(page, [mixed]);
    await seedScratch(page, mixed.source);
    await openPlayground(page);
    await toolbar(page)
      .getByRole("button", { name: /^Compile/ })
      .click();

    await expect(toolbar(page).getByText("1 error · 1 warning")).toBeVisible();
    const editor = page.locator(".monaco-editor").first();
    // The compiler's messages, unchanged, at the end of their lines.
    await expect(editor.getByText("Undeclared variable 'T2_HIHG'")).toBeVisible();
    await expect(editor.getByText("Implicit narrowing conversion from INT to BOOL")).toBeVisible();
    // Gutter markers sit on lines 17 (error) and 18 (warning).
    const errorGlyph = await editor.locator(".st-glyph-error").first().boundingBox();
    const warningGlyph = await editor.locator(".st-glyph-warning").first().boundingBox();
    expect(Math.abs(errorGlyph!.y - (await lineTop(page, 17)))).toBeLessThan(2);
    expect(Math.abs(warningGlyph!.y - (await lineTop(page, 18)))).toBeLessThan(2);

    const list = page.getByRole("listbox", { name: /Problems/ });
    await expect(list.getByRole("option")).toHaveCount(2);
    await expect(list.getByRole("option").first()).toContainText("Ln 17, Col 30");
    await expect(statusBar(page)).toContainText(/Failed \d\d:\d\d:\d\d · 1\.\d s/);

    // Selecting a problem moves the caret to it.
    await list.getByRole("option").nth(1).click();
    await expect(statusBar(page)).toContainText("Ln 18, Col 14");
    // Keyboard: Ctrl Shift M from the editor focuses the list; Enter opens the active problem.
    await page.keyboard.press("ControlOrMeta+Shift+M");
    await expect(list).toBeFocused();
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await expect(statusBar(page)).toContainText("Ln 17, Col 30");
  });

  test("a clean compile shows no problems, with the compiler that produced it", async ({
    page,
  }) => {
    await mockApi(page, [clean]);
    await seedScratch(page, clean.source);
    await openPlayground(page);
    await page.keyboard.press("ControlOrMeta+B");

    await expect(toolbar(page).getByText("Compiled · 0 problems")).toBeVisible();
    await expect(problems(page)).toContainText("No problems.");
    await expect(problems(page)).toContainText("with strucpp 1.0.0 in 1.9 s");
    await expect(page.locator(".monaco-editor .st-glyph-error")).toHaveCount(0);
  });

  test("warnings compile, with a note saying so", async ({ page }) => {
    await mockApi(page, [warning]);
    await seedScratch(page, warning.source);
    await openPlayground(page);
    await page.keyboard.press("F7");
    await expect(toolbar(page).getByText("Compiled · 1 warning")).toBeVisible();
    await expect(problems(page)).toContainText("Warnings do not stop the program from compiling.");
  });

  test("an error without a line is shown at the end of the file", async ({ page }) => {
    await mockApi(page, [eof]);
    await seedScratch(page, eof.source);
    await openPlayground(page);
    await page.keyboard.press("F7");
    await expect(page.locator(".st-eof-row")).toContainText("End of file");
    await expect(page.locator(".st-eof-row")).toContainText("Expected `END_PROGRAM`, found `EOF`.");
    await expect(problems(page)).toContainText("End of file");
    await expect(problems(page)).toContainText("The compiler gave no line for this error.");
  });

  test("compiles by itself when typing pauses and dims results while edited", async ({ page }) => {
    const compiled = await mockApi(page, [clean, mixed]);
    await seedScratch(page, clean.source);
    await openPlayground(page);
    await page.keyboard.press("F7");
    await expect(toolbar(page).getByText("Compiled · 0 problems")).toBeVisible();

    await page.locator(".monaco-editor .view-lines").first().click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("\n");
    await expect(toolbar(page).getByText("Edited · compiles when you pause")).toBeVisible();
    await expect(page.locator('[data-slot="st-editor"]')).toHaveAttribute("data-stale", "true");
    await expect(toolbar(page).getByText("1 error · 1 warning")).toBeVisible();
    expect(compiled).toHaveLength(2);
    expect(compiled[1]).toBe(`${clean.source}\n`);
  });

  test("the compile limit pauses compiling with a countdown", async ({ page }) => {
    await mockApi(page, [rateLimited]);
    await seedScratch(page, clean.source);
    await openPlayground(page);
    await page.keyboard.press("F7");

    await expect(problems(page)).toContainText("Compile limit reached.");
    await expect(problems(page)).toContainText(/You can compile again in 5\d s/);
    await expect(toolbar(page).getByRole("button", { name: /Compile in 5\d s/ })).toBeDisabled();
    await expect(toolbar(page).getByText("(paused")).toBeVisible();
    await expect(statusBar(page)).toContainText("Paused: compile limit");
  });

  test("an unavailable compiler offers Retry, which recovers", async ({ page }) => {
    await mockApi(page, [unavailable, clean]);
    await seedScratch(page, clean.source);
    await openPlayground(page);
    await page.keyboard.press("F7");

    const alert = problems(page).getByRole("alert");
    await expect(alert).toContainText("The compiler is unavailable");
    await expect(alert).toContainText(unavailable.body.error.request_id);
    await expect(statusBar(page)).toContainText("Compile failed: 503");
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect(problems(page)).toContainText("No problems.");
  });

  test("a compile timeout is reported with Retry", async ({ page }) => {
    await mockApi(page, [timeout]);
    await seedScratch(page, clean.source);
    await openPlayground(page);
    await page.keyboard.press("F7");
    await expect(problems(page).getByRole("alert")).toContainText(
      "The compile timed out after 10 s",
    );
    await expect(problems(page).getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(toolbar(page).getByText("Timed out after 10 s")).toBeVisible();
  });

  test("a program over 64 KiB is refused without a Retry", async ({ page }) => {
    await mockApi(page, [tooLarge]);
    await seedScratch(page, `(* ${"x".repeat(66 * 1024)} *)\n${clean.source}`, "big.st");
    await openPlayground(page);
    await expect(statusBar(page).getByText(/UTF-8 · 6\d KiB of 64 KiB/)).toHaveAttribute(
      "data-tone",
      "danger",
    );
    await toolbar(page)
      .getByRole("button", { name: /^Compile/ })
      .click();
    await expect(problems(page).getByRole("alert")).toContainText("Program is over 64 KiB");
    await expect(problems(page).getByRole("button", { name: "Retry" })).toHaveCount(0);
  });

  test("offline keeps editing, keeps the file and stops compiling", async ({ page, context }) => {
    await mockApi(page, [mixed]);
    await seedScratch(page, mixed.source);
    await openPlayground(page);
    await page.keyboard.press("F7");
    await expect(toolbar(page).getByText("1 error · 1 warning")).toBeVisible();

    await context.setOffline(true);
    await expect(page.getByText(/You are offline. Keep editing/)).toBeVisible();
    await expect(toolbar(page).getByRole("button", { name: /^Compile/ })).toBeDisabled();
    await expect(statusBar(page)).toContainText("Offline · edits kept in this browser");
    await expect(problems(page)).toContainText(/the problems below are from \d\d:\d\d:\d\d/);

    await page.locator(".monaco-editor .view-lines").first().click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("(* kept *)");
    await context.setOffline(false);
    await page.reload();
    await expect(page.locator(".monaco-editor").first()).toContainText("(* kept *)");
  });

  test("Changes vs example shows the diff against the example", async ({ page }) => {
    await mockApi(page, [clean]);
    await seedScratch(page, `${clean.source}(* added *)\n`);
    await openPlayground(page);
    await toolbar(page).getByRole("button", { name: "Changes vs example" }).click();
    await expect(page.getByText(/\+1 −0 lines · 1 change/)).toBeVisible();
    await toolbar(page).getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.locator('[data-slot="st-editor"]')).toHaveAttribute("data-mode", "edit");
  });

  test("the Compiler tab and status bar show the pinned toolchain", async ({ page }) => {
    await mockApi(page, [clean]);
    await seedScratch(page, clean.source);
    await openPlayground(page);
    await statusBar(page)
      .getByRole("button", { name: /strucpp 1\.0\.0: show compiler details/ })
      .click();
    await expect(page.getByRole("tab", { name: "Compiler", selected: true })).toBeVisible();
    await expect(page.getByText(toolchainInfo.runtime.image)).toBeVisible();
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  });

  test("the editor still works after leaving the page and coming back", async ({ page }) => {
    const crashes: string[] = [];
    page.on("pageerror", (error) => crashes.push(error.message));
    await mockApi(page, [clean]);
    await page.route("**/api/v1/projects?*", (route) =>
      route.fulfill({ json: { items: [], next_cursor: null } }),
    );
    await seedScratch(page, clean.source);
    await openPlayground(page);
    await page.getByRole("link", { name: "Projects" }).first().click();
    await expect(page).toHaveURL(/\/projects/);
    await page.getByRole("link", { name: "Playground" }).first().click();
    await expect(page.locator(".monaco-editor .view-lines").first()).toBeVisible();
    await page.locator(".monaco-editor .view-lines").first().click();
    await page.keyboard.type("(* back *)");
    await expect(page.locator(".monaco-editor").first()).toContainText("(* back *)");
    expect(crashes.filter((m) => /dispos|undefined/.test(m))).toEqual([]);
  });
});
