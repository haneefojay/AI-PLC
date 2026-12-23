import { expect, test, type Page } from "@playwright/test";

import failedRun from "./fixtures/runs/failed-run.json";
import { print } from "./fixtures/pdf";
import { apiError, mockSignedOut } from "./fixtures/session";
import { LIVE_RUN, mockWorkspace, open, PROJECT, runButton } from "./fixtures/workspace";

// The report page and its printout (frontend roadmap F7, design spec §16.1 to §16.3) against the
// mocked API of the workspace. Runs, reports, versions and traces are recorded from the real API.

const REPORT = `/reports/${failedRun.id}`;
const HASH = failedRun.program_sha256;
const agentRun = (scripted: boolean | null) => ({
  run: { scripted, spec_version_id: null },
  report: { scripted },
  rounds: [],
  explanation: "The motor latches until STOP_PB opens.",
});

async function noSidewaysScroll(page: Page) {
  const over = await page.evaluate(() =>
    [document.documentElement, document.querySelector('[data-slot="report-scroll"]')!].map(
      (el) => el.scrollWidth - el.clientWidth,
    ),
  );
  expect(Math.max(...over)).toBeLessThanOrEqual(1);
}

for (const colorScheme of ["light", "dark"] as const) {
  for (const width of [1440, 1024]) {
    test(`a member reads the whole report at ${width} px, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width, height: 900 });
      await mockWorkspace(page, { ladder: true, timerSince: 1000 });
      await page.goto(REPORT);

      await expect(page.getByRole("heading", { level: 1 })).toContainText("Motor start/stop");
      const report = page.getByRole("article", { name: "Verification report" });
      await expect(report).toContainText("Draft — requires engineer review");
      await expect(report).toContainText("Failed");
      await expect(page.locator("header").getByText(HASH)).toBeVisible();

      // The first failure is on the trace, and the drawing and the ladder follow the same cursor.
      const trace = page.getByRole("region", { name: "Plant and trace" });
      await expect(trace.locator('[data-slot="plant-view"]')).toBeVisible();
      await expect(trace.getByRole("combobox", { name: "Scenario" })).toHaveText("normal");
      const ladder = page.getByRole("region", { name: /^Ladder of v/ });
      await expect(ladder.getByTestId("ladder-flow")).toContainText("This run · normal");
      await expect(ladder.getByRole("button", { name: /Print/ })).toHaveCount(0);

      const st = page.getByRole("list", { name: /^Structured Text of v/ });
      await expect(st).toContainText("PROGRAM");
      await expect(st).toContainText("END_PROGRAM");
      await noSidewaysScroll(page);
    });
  }
}

test("Show in trace moves to the trace of that scenario", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto(REPORT);
  await page
    .getByRole("button", { name: /Show in trace for .* in estop-mid-run/ })
    .first()
    .click();
  const trace = page.getByRole("region", { name: "Plant and trace" });
  await expect(trace).toBeFocused();
  await expect(trace).toBeInViewport();
  await expect(trace.getByRole("combobox", { name: "Scenario" })).toHaveText("estop-mid-run");
});

test("Enlarge shows the plant at the same moment and Escape goes back", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto(REPORT);
  const small = page.getByRole("region", { name: "Plant", exact: true });
  const at = await small.getByText(/^at .* s$/).textContent();
  await small.getByRole("button", { name: "Enlarge" }).click();
  const dialog = page.getByRole("dialog", { name: "Motor start-stop" });
  await expect(dialog).toContainText(at!);
  const box = await dialog.locator('[data-slot="plant-view"]').boundingBox();
  expect(box!.width).toBeGreaterThan(1000);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(small.getByRole("button", { name: "Enlarge" })).toBeFocused();
});

test("the run page links to its report page", async ({ page }) => {
  await mockWorkspace(page);
  await open(page, `/runs/${failedRun.id}`);
  await page.getByRole("link", { name: "Open report page" }).click();
  await expect(page).toHaveURL(REPORT);
  await expect(page.getByRole("link", { name: "Open in the workspace" })).toHaveAttribute(
    "href",
    `/projects/${PROJECT}/runs/${failedRun.id}`,
  );
});

test("a signed-out member signs in and comes back to the report", async ({ page }) => {
  await mockSignedOut(page);
  await page.goto(REPORT);
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(REPORT)}`);
});

test("a missing run and another organisation's run are the same page", async ({ page }) => {
  await mockWorkspace(page);
  // The API gives the same 404 for both; an id it cannot read is a 422.
  const seen: string[] = [];
  for (const id of ["01a29a00-0000-7000-8000-00000000dead", "not-an-id"]) {
    if (id === "not-an-id")
      await page.route("**/api/v1/runs/not-an-id", (route) =>
        route.fulfill(apiError(422, "validation_error", "Not a run id.")),
      );
    await page.goto(`/reports/${id}`);
    await expect(page.getByRole("heading", { name: "Report not found", level: 1 })).toBeVisible();
    seen.push(await page.locator("main").innerText());
  }
  expect(seen[0]).toBe(seen[1]);
});

test("a failed load offers Retry and recovers", async ({ page }) => {
  await mockWorkspace(page);
  let down = true;
  await page.route(`**/api/v1/runs/${failedRun.id}/report`, (route) =>
    down
      ? route.fulfill(apiError(503, "unavailable", "The report is not available."))
      : route.fallback(),
  );
  await page.goto(REPORT);
  await expect(page.getByText("Could not load the report")).toBeVisible({ timeout: 15_000 });
  down = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("article", { name: "Verification report" })).toBeVisible();
});

test("a run that has not finished is followed until its report is there", async ({ page }) => {
  const api = await mockWorkspace(page);
  await open(page);
  await expect(runButton(page)).toBeEnabled();
  await runButton(page).click();
  await expect(page.getByRole("button", { name: "Stop run" })).toBeVisible();

  await page.goto(`/reports/${LIVE_RUN}`);
  await expect(page.getByText("This run has not finished yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the run" })).toBeVisible();
  api.finish();
  await api.emit({ type: "completed", status: "failed", failure_category: "assertions_failed" });
  await expect(page.getByRole("article", { name: "Verification report" })).toBeVisible();
});

test("an agent run without a usable program says so everywhere", async ({ page }) => {
  await mockWorkspace(page, { exhausted: true });
  await page.goto(REPORT);
  await expect(page.getByText("No program was generated, so there is no trace.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Structured Text" })).toContainText(
    "No program was generated.",
  );
  await expect(page.getByRole("link", { name: "Ladder" })).toHaveCount(0);
});

test("a run of an older plant version opens, and says what the drawing shows", async ({ page }) => {
  await mockWorkspace(page, { plantVersion: `sha256:${"0".repeat(64)}` });
  await page.goto(REPORT);
  const note = page.getByTestId("plant-changed");
  await expect(note).toContainText("The drawing shows the current one");
  await expect(page.locator('[data-slot="plant-view"]')).toBeVisible();
  // The report keeps the version that the run used.
  await expect(page.getByRole("article")).toContainText(failedRun.plant_version);

  await open(page, `/runs/${failedRun.id}`);
  await page.getByRole("tab", { name: /Trace/ }).click();
  await expect(note).toBeVisible();
});

test.describe("the scripted model is named wherever the result is", () => {
  test("on the report, the run and its explanation", async ({ page }) => {
    await mockWorkspace(page, { agentRun: agentRun(true) });
    await page.goto(REPORT);
    const report = page.getByRole("article");
    await expect(report.getByText("Scripted model", { exact: true })).toBeVisible();
    await expect(report).toContainText("not the work of an AI model");
    await expect(report).toContainText("Stored text of the scripted model, not written by an AI.");
    await expect(report).not.toContainText("Written by the model");

    await open(page, `/runs/${failedRun.id}`);
    // Beside the report, in the Agent pane and, once opened, in the run history.
    await expect(page.getByText("Scripted model", { exact: true })).toHaveCount(2);
    await page.getByRole("button", { name: "Run history" }).click();
    await expect(page.getByText("Scripted model", { exact: true })).toHaveCount(2);
  });

  test("on a program version, and on a manual run of it", async ({ page }) => {
    await mockWorkspace(page, { scriptedProgram: true });
    await open(page);
    const versions = page.getByRole("list", { name: "Program versions" });
    await expect(versions.getByText("Scripted model")).toHaveCount(1);
  });

  test("an older run says that the model was not recorded", async ({ page }) => {
    await mockWorkspace(page, { agentRun: agentRun(null) });
    await page.goto(REPORT);
    await expect(page.getByText("Model not recorded", { exact: true })).toBeVisible();
    await expect(page.getByRole("article")).not.toContainText("Written by the model");
  });

  test("a real model has no such label", async ({ page }) => {
    await mockWorkspace(page, { agentRun: agentRun(false) });
    await page.goto(REPORT);
    await expect(page.getByRole("article")).toContainText("Written by the model.");
    await expect(page.getByText("Scripted model")).toHaveCount(0);
    await expect(page.getByText("Model not recorded")).toHaveCount(0);
  });
});

test("the printout replaces the page with everything a reader needs", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await mockWorkspace(page, { ladder: true, agentRun: agentRun(true) });
  await page.goto(REPORT);
  await expect(page.getByRole("list", { name: /^Structured Text of v/ })).toBeVisible();
  await expect(page.getByTestId("ladder-flow")).toBeVisible();
  const lines = await page
    .getByRole("list", { name: /^Structured Text of v/ })
    .locator("li")
    .count();

  await page.emulateMedia({ media: "print", colorScheme: "dark" });
  const paper = page.locator("body > .report-print");
  await expect(paper).toBeVisible();
  await expect(paper).toHaveCSS("color-scheme", "light");
  for (const text of [
    "Draft — requires engineer review",
    "Failed",
    "Scripted model",
    HASH,
    "Provenance",
  ]) {
    await expect(paper.getByText(text).first()).toBeVisible();
  }
  await expect(paper.locator(".st-listing > li")).toHaveCount(lines);
  await expect(paper.locator(".ladder-print [data-rung]").first()).toBeVisible();
  await expect(paper.getByText(/had not loaded/)).toHaveCount(0);
  // No controls, and nothing of the screen.
  await expect(page.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("link")).toHaveCount(0);
  // The ladder of the workspace has its own printout, which stays away here.
  await expect(page.locator("body > .ladder-print")).toHaveCount(0);

  // On paper: the report and the program upright, the ladder on its side, each on a new page.
  const pages = await print(page);
  const upright = pages.filter((sheet) => sheet.width === 210 && sheet.height === 297);
  const sideways = pages.filter((sheet) => sheet.width === 297 && sheet.height === 210);
  expect(upright.length + sideways.length).toBe(pages.length);
  expect(pages.slice(-sideways.length)).toEqual(sideways);
  expect(sideways.length).toBeGreaterThan(0);
  pages.forEach((sheet, i) => {
    expect(sheet.text).toContain("Draft — requires engineer review");
    expect(sheet.text).toContain(`Page ${i + 1} of ${pages.length}`);
  });
  const program = pages.findIndex((sheet) => sheet.text.includes("END_PROGRAM"));
  expect(program).toBeGreaterThan(0);
  expect(pages[program].text).toContain("Structured Text of v2");
  expect(pages[program].text).not.toContain("Provenance");

  await page.emulateMedia({ media: "screen" });
  await expect(paper).toHaveCount(0);
});

test("a phone reads the report and the program, without the trace", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockWorkspace(page, { ladder: true });
  await page.goto(REPORT);
  await expect(page.getByRole("article", { name: "Verification report" })).toBeVisible();
  await expect(
    page.getByText("Open on a larger screen to see the plant and the trace."),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Ladder of v/ })).toBeVisible();
  await expect(page.getByRole("list", { name: /^Structured Text of v/ })).toBeVisible();
  await noSidewaysScroll(page);
});
