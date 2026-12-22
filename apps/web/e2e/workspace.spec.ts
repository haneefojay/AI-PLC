import { expect, test, type Page, type Route, type WebSocketRoute } from "@playwright/test";

import clean from "./fixtures/compile/clean.json";
import motorDetail from "./fixtures/plants/motor-start-stop.json";
import motorNormal from "./fixtures/plants/motor-start-stop.normal.trace.json";
import plants from "./fixtures/plants/plants.json";
import failedReport from "./fixtures/runs/failed-report.json";
import failedRun from "./fixtures/runs/failed-run.json";
import programs from "./fixtures/runs/programs.json";
import { apiError, mockSignedIn, ORG_ID, USAGE, USER_ID } from "./fixtures/session";
import toolchainInfo from "./fixtures/toolchain-info.json";

// The run workspace and the run route (frontend roadmap F4, design spec §13) against a mocked
// API that keeps state; reports, runs and versions are recorded from the real API.
// runs.live.spec.ts runs the same screens against a real run worker.

const PROJECT = failedRun.project_id;
const LIVE_RUN = "01a29a00-0000-7000-8000-000000000001";
const SOURCE = programs[1].source; // v2, the known-bad program: the latest version here
const TS = "2026-12-21T10:00:00Z";

interface MockOptions {
  archived?: boolean;
  bench?: boolean;
  exhausted?: boolean;
  /** No version and no run yet. */
  empty?: boolean;
  usage?: Record<string, unknown>;
  /** Answer to `POST /v1/runs` in place of a new run. */
  refuseRun?: ReturnType<typeof apiError>;
  /** Another tab saved a draft: the first PUT conflicts with this text. */
  conflictWith?: string;
}

async function mockWorkspace(page: Page, options: MockOptions = {}) {
  await mockSignedIn(page);
  const calls = { saves: 0, runs: [] as (string | undefined)[], puts: [] as string[], cancels: 0 };
  const exhausted = { status: "error", failure_category: "budget_exhausted" };
  const run = options.exhausted
    ? {
        ...failedRun,
        ...exhausted,
        mode: "agent",
        program_id: null,
        program_sha256: null,
        scenarios_done: 0,
      }
    : options.bench
      ? { ...failedRun, mode: "agent", plant_id: "spec-bench", verification_level: "specification" }
      : failedRun;
  const report = options.exhausted
    ? {
        ...failedReport,
        ...exhausted,
        program: null,
        error: { message: "The run reached its budget." },
        compile: { ok: false, diagnostics: [] },
        summary: {
          scenarios_total: 3,
          scenarios_passed: 0,
          scenarios_not_run: 3,
          assertions_checked: 0,
          assertions_failed: 0,
        },
        scenarios: failedReport.scenarios.map((scenario) => ({
          ...scenario,
          outcome: "not_run",
          assertions: [],
          trace_sha256: null,
        })),
      }
    : options.bench
      ? {
          ...failedReport,
          verification_level: "specification",
          plant: { ...failedReport.plant, id: "spec-bench", name: "Specification bench" },
        }
      : failedReport;
  const versions = options.empty ? [] : [programs[1], programs[2]];
  let draft: Record<string, unknown> | null = null;
  let revision = 0;
  let live: Record<string, unknown> | null = null;
  let socket: WebSocketRoute | null = null;
  let seq = 0;

  const makeDraft = (source: string, base: unknown) => {
    revision += 1;
    return {
      project_id: PROJECT,
      source,
      sha256: "0".repeat(64),
      size_bytes: source.length,
      base_program_id: base,
      revision,
      updated_at: TS,
    };
  };
  if (options.conflictWith !== undefined) revision = 4;

  await page.routeWebSocket(/\/api\/v1\/runs\/.*\/events/, (ws) => {
    socket = ws;
  });
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/") && url.pathname !== "/api/v1/me",
    async (route: Route) => {
      const request = route.request();
      const method = request.method();
      const parts = new URL(request.url()).pathname.split("/").slice(3);
      const at = (...want: string[]) =>
        parts.length === want.length && want.every((w, i) => w === "*" || w === parts[i]);
      const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });

      if (at("me", "usage"))
        return json({
          runs: { ...USAGE.runs, active: live && !live.finished_at ? 1 : 0, ...options.usage },
        });
      if (at("plants")) return json(plants);
      if (at("plants", "motor-start-stop")) return json(motorDetail);
      if (at("toolchain", "info")) return json(toolchainInfo);
      if (at("toolchain", "compile")) return json(clean.response);
      if (at("projects", PROJECT))
        return json({
          id: PROJECT,
          organization_id: ORG_ID,
          name: "Motor start/stop",
          description: "",
          created_by_user_id: USER_ID,
          created_at: "2026-12-10T09:00:00Z",
          updated_at: "2026-12-17T15:30:00Z",
          archived_at: options.archived ? TS : null,
        });
      if (at("projects", PROJECT, "programs")) {
        if (method === "POST") {
          calls.saves += 1;
          const { source } = request.postDataJSON() as { source: string };
          if (versions[0]?.source === source) return json(versions[0]);
          const saved = { ...programs[0], source, version: (versions[0]?.version ?? 0) + 1 };
          versions.unshift(saved);
          return json(saved, 201);
        }
        return json({ items: versions, next_cursor: null });
      }
      if (at("programs", "*")) {
        const found = [...versions, ...programs].find((p) => p.id === parts[1]);
        return found ? json(found) : route.fulfill(apiError(404, "not_found", "Not found."));
      }
      if (at("projects", PROJECT, "program-draft")) {
        if (method === "GET") return json({ draft });
        if (method === "DELETE") {
          draft = null;
          return route.fulfill({ status: 204 });
        }
        const body = request.postDataJSON() as Record<string, unknown>;
        calls.puts.push(String(body.source));
        if (options.conflictWith !== undefined && body.revision !== revision) {
          return route.fulfill(
            apiError(409, "conflict", "The draft changed elsewhere.", [
              {
                current: {
                  ...makeDraft(options.conflictWith, versions[0]?.id ?? null),
                  revision: (revision = 5),
                },
              },
            ]),
          );
        }
        draft = makeDraft(String(body.source), body.base_program_id);
        return json(draft);
      }
      if (at("projects", PROJECT, "runs"))
        return json({
          items: options.empty ? [] : [...(live ? [live] : []), run],
          next_cursor: null,
        });
      if (at("runs") && method === "POST") {
        calls.runs.push(request.headers()["idempotency-key"]);
        if (options.refuseRun) return route.fulfill(options.refuseRun);
        live = {
          ...failedRun,
          id: LIVE_RUN,
          status: "queued",
          failure_category: null,
          queue_position: 1,
          scenarios_done: 0,
          last_event_seq: 0,
          created_at: new Date().toISOString(),
          started_at: null,
          finished_at: null,
        };
        return json(live, 201);
      }
      if (at("runs", LIVE_RUN) && live) return json(live);
      if (at("runs", LIVE_RUN, "cancel")) {
        calls.cancels += 1;
        live = { ...live, cancel_requested_at: TS };
        return json(live);
      }
      if (at("runs", LIVE_RUN, "report"))
        return live?.finished_at
          ? json({ ...failedReport, run_id: LIVE_RUN })
          : route.fulfill(apiError(409, "conflict", "The run has not finished."));
      if (at("runs", failedRun.id)) return json(run);
      if (at("runs", failedRun.id, "report")) return json(report);
      if (at("runs", "*", "trace")) return json(motorNormal);
      return route.fulfill(apiError(404, "not_found", "Not found."));
    },
  );

  return {
    calls,
    /** Sends run events on the open socket, numbered in order. */
    async emit(...events: Record<string, unknown>[]) {
      await expect.poll(() => socket !== null).toBe(true);
      for (const event of events) socket!.send(JSON.stringify({ ...event, seq: ++seq, ts: TS }));
    },
    finish() {
      live = {
        ...live,
        status: "failed",
        failure_category: "assertions_failed",
        scenarios_done: 3,
        started_at: TS,
        finished_at: TS,
      };
    },
  };
}

const editor = (page: Page) => page.locator(".monaco-editor").first();
const runButton = (page: Page) => page.getByRole("button", { name: "Run", exact: true });

async function open(page: Page, path = "") {
  await page.goto(`/projects/${PROJECT}${path}`);
}

async function typeAtStart(page: Page, text: string) {
  await editor(page).locator(".view-lines").click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.type(text);
}

/** Nothing is cut off sideways: not the page, the run bar, the editor toolbar or a pane's bar. */
async function expectNoSidewaysOverflow(page: Page) {
  const over = await page.evaluate(() =>
    [
      document.documentElement,
      ...document.querySelectorAll('[role="toolbar"], [data-workspace-pane-header]'),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.getAttribute("aria-label") ?? el.tagName),
  );
  expect(over).toEqual([]);
}

test("a double click is one save and one run, followed live to its stored report", async ({
  page,
}) => {
  const api = await mockWorkspace(page);
  await open(page);
  await expect(editor(page).locator(".view-lines")).toBeVisible();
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
  await page
    .getByRole("link", { name: /No program was generated/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  await expect(page.getByText("The run reached its budget.")).toBeVisible();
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
  await expect(page.getByText("The run reached its budget.")).toBeVisible();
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
  await expect(page.getByRole("link", { name: /spec-bench/ }).first()).toBeVisible();
  await expect(page.locator("#run-plant")).toHaveText("Choose a plant");
  await expect(runButton(page)).toBeDisabled();
  await open(page, `/runs/${failedRun.id}`);
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  await expect(page.locator("#run-plant")).toHaveText("No plant view");
  await expect(page.getByText("This run has no plant view.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Show in trace" })).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("a new project is ready to write in, and says what Run needs", async ({ page }) => {
  await mockWorkspace(page, { empty: true });
  await open(page);
  await expect(page.getByText("Choose a plant", { exact: true }).first()).toBeVisible();
  await expect(runButton(page)).toBeDisabled();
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
      await page.getByRole("button", { name: "Runs", exact: true }).click();
      await expect(page.getByRole("button", { name: /the Runs pane$/ })).toBeVisible();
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
  await page.getByRole("separator", { name: "Resize the Runs pane" }).focus();
  await page.keyboard.press("Shift+F6");
  expect(await focusedRegion(page)).toBe("bottom");
});

test("F6 still works after a run was opened and left", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspace(page);
  await open(page);
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  await page.getByRole("link", { name: /Failed/ }).click();
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  const order: (string | null)[] = [];
  await page.getByRole("separator", { name: "Resize the Runs pane" }).focus();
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
  await expect(page.getByRole("button", { name: "Program", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Runs", exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "Expand the Evidence pane" })).toBeVisible();
  // A tab of the folded dock opens it; the bar's button brings the pane back with focus in it.
  await page.getByRole("tab", { name: "Run log" }).click();
  await expect(page.getByRole("button", { name: "Collapse the Evidence pane" })).toBeVisible();
  await page.getByRole("button", { name: "Program", exact: true }).click();
  await expect(page.getByRole("button", { name: "Collapse the Program pane" })).toBeFocused();
  expect(await paneWidth(page, "workspace-left")).toBe(264);
});

test("a pane folded on a run's page is folded on return to the draft", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspace(page);
  await open(page);
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  await page.getByRole("link", { name: /Failed/ }).click();
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  await page.keyboard.press("Control+Shift+Digit1");
  await expect(page.getByRole("button", { name: "Program", exact: true })).toBeVisible();
  await page.goBack();
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  await expect(page.getByRole("button", { name: "Program", exact: true })).toBeVisible();
});

test("Show in trace opens a folded dock", async ({ page }) => {
  await mockWorkspace(page);
  await open(page, `/runs/${failedRun.id}`);
  await page.getByRole("button", { name: "Collapse the Evidence pane" }).click();
  await page.getByRole("button", { name: "Show in trace" }).first().click();
  await expect(page.getByRole("region", { name: "Plant" })).toContainText("at 2.00 s");
  await expect(page.getByRole("button", { name: "Collapse the Evidence pane" })).toBeVisible();
});

test("at 1024 px the runs open as a sheet over the editor", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await mockWorkspace(page);
  await open(page);
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  const runs = page.getByRole("button", { name: "Runs", exact: true });
  await runs.click();
  const sheet = page.getByRole("dialog", { name: "Runs" });
  await expect(sheet.getByText("History")).toBeVisible();
  await expect(page.getByRole("button", { name: "Collapse the Program pane" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(runs).toBeFocused();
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
  for (const action of ["the Program pane", "the evidence dock", "the Runs pane"]) {
    await expect(sheet.getByRole("cell", { name: `Collapse or expand ${action}` })).toBeVisible();
  }
  await expect(sheet.getByRole("row", { name: /the evidence dock/ })).toContainText("CtrlShift2");
});
