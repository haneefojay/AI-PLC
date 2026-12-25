import { expect, test, type Page } from "@playwright/test";

import motorNormal from "./fixtures/plants/motor-start-stop.normal.trace.json";
import failedRun from "./fixtures/runs/failed-run.json";
import { apiError } from "./fixtures/session";
import {
  editor,
  expectNoSidewaysOverflow,
  LIVE_RUN,
  mockWorkspace,
  open,
  openHistory,
  PROJECT,
  runButton,
  SOURCE,
  typeAtStart,
} from "./fixtures/workspace";

// The run workspace and the run route (frontend roadmap F4, design spec §13) against a mocked
// API that keeps state (fixtures/workspace.ts). agent.spec.ts covers the Agent pane and the spec;
// runs.live.spec.ts runs the same screens against a real run worker.

test("a double click is one save and one run, followed live to its stored report", async ({
  page,
}) => {
  const api = await mockWorkspace(page);
  await open(page);
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  await typeAtStart(page, "(* edited *) "); // unchanged text would run its own version, unsaved
  await expect(runButton(page)).toBeEnabled();
  await runButton(page).dblclick();

  await expect(page.getByRole("button", { name: "Stop run" })).toBeVisible();
  expect(api.calls.saves).toBe(1);
  expect(api.calls.runs).toHaveLength(1);
  expect(api.calls.runs[0]).toMatch(/^[0-9a-f-]{36}$/);

  await api.emit(
    { type: "stage_changed", status: "compiling" },
    { type: "stage_changed", status: "simulating" },
    {
      type: "scenario_started",
      scenario: "normal",
      index: 0,
      total: 3,
      faults: [],
      duration_ms: 20000,
      step_ms: 50,
      signals: motorNormal.signals.map(({ values: _, ...s }: Record<string, unknown>) => s),
    },
  );
  await expect(page.getByTestId("status-run")).toHaveText("Simulating 1 of 3");
  await expect(page.getByRole("list", { name: "Run stages" })).toContainText("scenario 1 of 3");

  // As the worker does: the final stage first, then `completed`. The stream must stay open for it:
  // with one run at a time, Run opens again only once usage is read again.
  await api.emit({ type: "stage_changed", status: "failed" });
  await expect(page.getByTestId("status-run")).toContainText("Failed");
  api.finish();
  await api.emit({ type: "completed", status: "failed", failure_category: "assertions_failed" });
  await expect(page.getByTestId("status-run")).toContainText("Failed");
  await expect(runButton(page)).toBeEnabled();
  await expect(page.getByRole("table", { name: "Assertions" })).toContainText("Failed in 2 of 3");
});

test("stop asks once and waits for the worker", async ({ page }) => {
  const api = await mockWorkspace(page);
  await open(page);
  await runButton(page).click();
  await page.getByRole("button", { name: "Stop run" }).click();
  await expect(page.getByRole("button", { name: /Stopping/ })).toBeDisabled();
  expect(api.calls.cancels).toBe(1);
});

test("the daily limit and a refused run say why", async ({ page }) => {
  await mockWorkspace(page, { usage: { used_today: 50, remaining_today: 0 } });
  await open(page);
  await expect(page.getByText(/Daily limit reached · next run at/)).toBeVisible();
  await expect(runButton(page)).toBeDisabled();
  await expect(page.getByTestId("header-usage")).toContainText("50 of 50");
});

test("a 429 on the click shows the same reason", async ({ page }) => {
  await mockWorkspace(page, {
    refuseRun: apiError(429, "quota_exceeded", "A run is already active.", [
      { quota: "concurrent_runs", limit: 1, used: 1, resets_at: null },
    ]),
  });
  await open(page);
  await runButton(page).click();
  await expect(page.getByRole("toolbar", { name: "Run" })).toContainText("A run is already active");
});

test("typing saves the draft once typing stops, never a version", async ({ page }) => {
  const api = await mockWorkspace(page);
  await open(page);
  await typeAtStart(page, "(* pump *) ");
  await expect(page.getByText(/^Draft saved/)).toBeVisible();
  expect(api.calls.puts.at(-1)).toBe(`(* pump *) ${SOURCE}`);
  expect(api.calls.puts.length).toBeLessThanOrEqual(2);
  expect(api.calls.saves).toBe(0);
});

test("with Autosave off nothing leaves the browser, and a reload offers it back", async ({
  page,
}) => {
  const api = await mockWorkspace(page);
  await page.addInitScript(() => localStorage.setItem("zoralogic-autosave", "false"));
  page.on("dialog", (dialog) => void dialog.accept()); // the unsaved-changes warning
  await open(page);
  await typeAtStart(page, "(* local *) ");
  await expect(page.getByText("Only in this browser")).toBeVisible();
  await page.waitForTimeout(1500); // past the autosave delay
  expect(api.calls.puts).toEqual([]);

  await page.reload();
  await expect(page.getByText(/This browser has changes from/)).toBeVisible();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(editor(page)).toContainText("(* local *)");
});

test("a draft changed elsewhere is never overwritten without a choice", async ({ page }) => {
  const api = await mockWorkspace(page, { conflictWith: "(* from the other tab *)\n" });
  await open(page);
  await typeAtStart(page, "(* mine *) ");
  const dialog = page.getByRole("dialog", { name: /changed in another tab or device/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close", exact: true }).first()).toBeFocused();
  const sent = api.calls.puts.length;
  await page.waitForTimeout(1500);
  expect(api.calls.puts).toHaveLength(sent);

  await dialog.getByRole("button", { name: "Keep mine" }).click();
  await expect(page.getByText(/^Draft saved/)).toBeVisible();
  expect(api.calls.puts.at(-1)).toContain("(* mine *)");
});

test("opening a run leaves the draft as it was", async ({ page }) => {
  await mockWorkspace(page);
  await open(page);
  await typeAtStart(page, "(* kept *) ");
  await expect(page.getByText(/^Draft saved/)).toBeVisible();

  await openHistory(page);
  await page.getByRole("link", { name: /Failed/ }).click();
  await expect(page).toHaveURL(new RegExp(`/runs/${failedRun.id}$`));
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  await expect(page.getByText("2 assertions failed in 3 of 3 scenarios.")).toBeVisible();

  await page.getByRole("tab", { name: "Program v2" }).click();
  await expect(page.getByText("This is the version this run verified.")).toBeVisible();
  await expect(editor(page)).not.toContainText("(* kept *)");
  await page.getByRole("link", { name: "Back to your draft" }).click();
  await expect(editor(page)).toContainText("(* kept *)");
});

test("with Autosave off, a run route keeps and runs the text just left", async ({ page }) => {
  const api = await mockWorkspace(page);
  await page.addInitScript(() => localStorage.setItem("zoralogic-autosave", "false"));
  await open(page);
  await typeAtStart(page, "(* unsent *) ");
  await expect(page.getByText("Only in this browser")).toBeVisible();
  await openHistory(page);
  await page.getByRole("link", { name: /Failed/ }).click();
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();

  await page.getByRole("link", { name: "Motor start/stop", exact: true }).click();
  await expect(editor(page)).toContainText("(* unsent *)");
  expect(api.calls.puts).toEqual([]);

  await page.getByRole("link", { name: /Failed/ }).click();
  const saved = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith(`/projects/${PROJECT}/programs`),
  );
  await page.getByRole("button", { name: "Run your draft" }).click();
  expect((await saved).postDataJSON().source).toContain("(* unsent *)");
  await expect(page).toHaveURL(new RegExp(`/runs/${LIVE_RUN}$`));
});

test("Show in trace opens the failing scenario at the failure", async ({ page }) => {
  await mockWorkspace(page);
  await open(page, `/runs/${failedRun.id}`);
  await page.getByRole("button", { name: "Show in trace" }).first().click();
  await expect(page.getByRole("tab", { name: "Trace & plant" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("region", { name: "Plant" })).toContainText("at 2.00 s");
});

test("an unknown run says so", async ({ page }) => {
  await mockWorkspace(page);
  await open(page, "/runs/01a29a00-0000-7000-8000-00000000dead");
  await expect(page.getByText("Run not found")).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to the project" })).toBeVisible();
});

test("an archived project is read-only", async ({ page }) => {
  await mockWorkspace(page, { archived: true });
  await open(page);
  await expect(page.getByText(/Archived projects are read-only/)).toBeVisible();
  await expect(runButton(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save version" })).toHaveCount(0);
});

test("budget exhaustion without a program renders history, report, dock and program tab", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspace(page, { exhausted: true });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/^\/api\/v1\/programs\/?$/.test(new URL(request.url()).pathname))
      requests.push(request.url());
  });
  await open(page);
  await openHistory(page);
  await page
    .getByRole("link", { name: /No program was generated/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  await expect(
    page.getByText(/Not enough AI budget is left this month\. Nothing is concluded/).first(),
  ).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Run summary" })).toContainText(
    "No program was generated.",
  );
  await page.getByRole("tab", { name: "Program", exact: true }).click();
  await expect(page.getByRole("tabpanel", { name: "Program" })).toContainText(
    "No program was generated.",
  );
  await expect(editor(page)).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("a phone shows the history and report when no program was generated", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockWorkspace(page, { exhausted: true });
  await open(page);
  await page
    .getByRole("link", { name: /No program was generated/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: /No program was generated/ })).toBeVisible();
  await expect(
    page.getByText(/Not enough AI budget is left this month\. Nothing is concluded/).first(),
  ).toBeVisible();
  await expectNoSidewaysOverflow(page);
});

test("a specification bench is neither a manual default nor a plant to load on the run route", async ({
  page,
}) => {
  await mockWorkspace(page, { bench: true });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/plants/spec-bench")) requests.push(request.url());
  });
  await open(page);
  await openHistory(page);
  await expect(page.getByRole("link", { name: /No plant/ }).first()).toBeVisible();
  await expect(page.locator("#run-plant")).toHaveText("Choose a plant");
  await expect(runButton(page)).toBeDisabled();
  await open(page, `/runs/${failedRun.id}`);
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  await expect(page.locator("#run-plant")).toHaveText("No plant view");
  await expect(page.getByText("This run has no plant view.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Show in trace" })).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("a new project opens on its spec, and the program is one press away", async ({ page }) => {
  await mockWorkspace(page, { empty: true });
  await open(page);
  await expect(page.getByText("No spec yet", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Write the program yourself" }).click();
  await expect(page.getByText("Choose a plant", { exact: true }).first()).toBeVisible();
  await expect(runButton(page)).toBeDisabled();
  await openHistory(page);
  await expect(page.getByText("No runs yet")).toBeVisible();
});

for (const width of [1440, 1100, 1024]) {
  test(`nothing is cut off at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockWorkspace(page);
    await open(page);
    await expect(page.getByText("Saved as v2")).toBeVisible();
    await expect(page.getByText("Draft — requires engineer review")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save version" })).toBeInViewport();
    await expectNoSidewaysOverflow(page);
    // The outcome shows whole in the run bar, however narrow.
    const outcome = page.getByRole("list", { name: "Run stages" }).getByText("Failed");
    await expect(outcome).toBeInViewport({ ratio: 1 });
    if (width < 1280) {
      await page.getByRole("button", { name: "Agent", exact: true }).click();
      await expect(page.getByRole("button", { name: /the Agent pane$/ })).toBeVisible();
      await expectNoSidewaysOverflow(page);
      await page.getByRole("button", { name: "Changes" }).click();
      await expect(page.getByRole("combobox", { name: "Compare against" })).toBeVisible();
      await expectNoSidewaysOverflow(page);
    }
  });
}

test("a phone gets the read-only report", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockWorkspace(page);
  await open(page, `/runs/${failedRun.id}`);
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  await expect(page.getByText(/Open on a larger screen/)).toBeVisible();
  await expect(page.locator(".monaco-editor")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Run/ })).toHaveCount(0);
  await expectNoSidewaysOverflow(page);
});

// --- the panes (design spec §4, §7) ------------------------------------------------------------

/** The region that holds focus, among the page's visible ones. */
const focusedRegion = (page: Page) =>
  page.evaluate(
    () =>
      document.activeElement
        ?.closest("[data-workspace-region]")
        ?.getAttribute("data-workspace-region") ?? null,
  );

/** The run bar's button for the folded pane, not the centre's Spec | Program switch. */
const programOpener = (page: Page) =>
  page.getByRole("toolbar", { name: "Run" }).getByRole("button", { name: "Program", exact: true });

const paneWidth = async (page: Page, id: string) =>
  Math.round((await page.locator(`#${id}:visible`).boundingBox())?.width ?? 0);

test("F6 goes round the panes, from the code and from a separator too", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspace(page);
  await open(page);
  await editor(page).locator(".view-lines").click();
  const order: (string | null)[] = [];
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("F6");
    order.push(await focusedRegion(page));
  }
  expect(order).toEqual(["bottom", "right", "top", "left", "editor"]);
  // Back in the editor, focus is in the code again.
  await page.keyboard.type("(* typed *)");
  await expect(editor(page)).toContainText("(* typed *)");
  await page.keyboard.press("Shift+F6");
  expect(await focusedRegion(page)).toBe("left");

  await page.getByRole("separator", { name: "Resize the Program pane" }).focus();
  await page.keyboard.press("F6");
  expect(await focusedRegion(page)).toBe("editor");
  await page.getByRole("separator", { name: "Resize the Agent pane" }).focus();
  await page.keyboard.press("Shift+F6");
  expect(await focusedRegion(page)).toBe("bottom");
});

test("F6 still works after a run was opened and left", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspace(page);
  await open(page);
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  await openHistory(page);
  await page.getByRole("link", { name: /Failed/ }).click();
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  const order: (string | null)[] = [];
  await page.getByRole("separator", { name: "Resize the Agent pane" }).focus();
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("F6");
    order.push(await focusedRegion(page));
  }
  expect(order).toEqual(["right", "top", "left", "editor", "bottom"]);
});

test("Ctrl Shift 1, 2 and 3 fold the panes, and the layout is kept", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspace(page);
  await open(page);
  await editor(page).locator(".view-lines").click();
  expect(await paneWidth(page, "workspace-left")).toBe(264);
  expect(await paneWidth(page, "workspace-right")).toBe(384);
  await page.keyboard.press("Control+Shift+Digit1");
  await page.keyboard.press("Control+Shift+Digit2");
  await page.keyboard.press("Control+Shift+Digit3");
  await expect(page.getByRole("button", { name: "Expand the Evidence pane" })).toBeVisible();
  await expect(programOpener(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Agent", exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "Expand the Evidence pane" })).toBeVisible();
  // A tab of the folded dock opens it; the bar's button brings the pane back with focus in it.
  await page.getByRole("tab", { name: "Run log" }).click();
  await expect(page.getByRole("button", { name: "Collapse the Evidence pane" })).toBeVisible();
  await programOpener(page).click();
  await expect(page.getByRole("button", { name: "Collapse the Program pane" })).toBeFocused();
  expect(await paneWidth(page, "workspace-left")).toBe(264);
});

test("a pane folded on a run's page is folded on return to the draft", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspace(page);
  await open(page);
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  await openHistory(page);
  await page.getByRole("link", { name: /Failed/ }).click();
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  await page.keyboard.press("Control+Shift+Digit1");
  await expect(programOpener(page)).toBeVisible();
  await page.goBack();
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  await expect(programOpener(page)).toBeVisible();
});

test("Show in trace opens a folded dock", async ({ page }) => {
  await mockWorkspace(page);
  await open(page, `/runs/${failedRun.id}`);
  await page.getByRole("button", { name: "Collapse the Evidence pane" }).click();
  await page.getByRole("button", { name: "Show in trace" }).first().click();
  await expect(page.getByRole("region", { name: "Plant" })).toContainText("at 2.00 s");
  await expect(page.getByRole("button", { name: "Collapse the Evidence pane" })).toBeVisible();
});

test("at 1024 px the agent opens as a sheet over the editor", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await mockWorkspace(page);
  await open(page);
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  const opener = page.getByRole("button", { name: "Agent", exact: true });
  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Agent" });
  await expect(sheet.getByRole("button", { name: "Run history" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Collapse the Program pane" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("a window made narrow is read-only, and keeps the editor for when it is wide again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const api = await mockWorkspace(page);
  await open(page);
  await typeAtStart(page, "(* kept *) ");
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(page.getByText(/Open on a larger screen/)).toBeVisible();
  await expect(editor(page)).toBeHidden();
  await expect(runButton(page)).toBeHidden();
  await page.keyboard.press("ControlOrMeta+Shift+Enter");
  await expectNoSidewaysOverflow(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(editor(page)).toContainText("(* kept *)");
  await editor(page).locator(".view-lines").click();
  // The editor was never torn down: its undo history is there too.
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+z");
    await expect(editor(page)).not.toContainText("(* kept *)", { timeout: 100 });
  }).toPass();
  expect(await paneWidth(page, "workspace-right")).toBe(384);
  expect(api.calls.runs).toHaveLength(0);
});

test("the shortcuts sheet lists the workspace's shortcuts", async ({ page }) => {
  await mockWorkspace(page);
  await open(page);
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  await page.getByRole("heading", { name: "Program", exact: true }).click();
  await page.keyboard.press("?");
  const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  for (const action of ["the Program pane", "the evidence dock", "the Agent pane"]) {
    await expect(sheet.getByRole("cell", { name: `Collapse or expand ${action}` })).toBeVisible();
  }
  await expect(sheet.getByRole("row", { name: /the evidence dock/ })).toContainText("CtrlShift2");
});

test("only a passed program offers a deployment request from the run workspace", async ({
  page,
}) => {
  await mockWorkspace(page);
  const url = "/projects/" + PROJECT + "/runs/" + failedRun.id;
  await page.goto(url);
  const review = page.getByRole("button", { name: /Review & approve/ });
  const deploy = page.getByRole("button", { name: /^Deploy,/ });
  await expect(review).toBeDisabled();
  await expect(deploy).toBeDisabled();
  await page.route("**/api/v1/runs/" + failedRun.id, (r) =>
    r.fulfill({
      json: {
        ...failedRun,
        status: "passed",
        scripted: false,
        verification_level: "reference_plant",
      },
    }),
  );
  await page.reload();
  await expect(page.getByRole("link", { name: /^Deploy,/ })).toHaveAttribute(
    "href",
    "/deployments?project=" + PROJECT,
  );
  await page.getByRole("link", { name: /Review & approve/ }).click();
  await expect(page).toHaveURL("/deployments?run=" + failedRun.id);
});
