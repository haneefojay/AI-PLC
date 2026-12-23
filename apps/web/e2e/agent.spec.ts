import { expect, test, type Page } from "@playwright/test";

import failedReport from "./fixtures/runs/failed-report.json";
import programs from "./fixtures/runs/programs.json";
import { apiError } from "./fixtures/session";
import { editor, expectNoSidewaysOverflow, mockWorkspace, open } from "./fixtures/workspace";

// Describe, confirm the spec and follow agent runs (frontend roadmap F5, design spec §14) against
// a mocked API that keeps state. agent.live.spec.ts runs the flow against the real one.

const TS = "2026-12-22T09:12:00Z";
const VERSION = "01a29a00-0000-7000-8000-000000000101";
const CONVEYOR = {
  version: 1,
  io: [
    { tag: "START", description: "Start", type: "BOOL", direction: "input", address: 0 },
    {
      tag: "ESTOP",
      description: "Emergency stop",
      type: "BOOL",
      direction: "input",
      address: 1,
      role: "estop",
      active: "high",
    },
    { tag: "MOTOR", description: "Conveyor", type: "BOOL", direction: "output", address: 0 },
  ],
  timers: [],
  steps: ["Start the motor on START. Stop on emergency stop."],
  interlocks: [],
  assumptions: [],
  open_questions: [] as string[],
  scenarios: [
    { id: "normal", description: "Start", duration_s: 6, actions: [{ at_s: 3, press: "START" }] },
  ],
  assertions: [
    {
      id: "A1",
      text: "Starts promptly",
      expression: "eventually(MOTOR, within: 1s) after START",
    },
  ],
};
const message = (role: "user" | "assistant", text: string) => ({ role, text, created_at: TS });
const EMPTY = { revision: 0, draft: null, plant_id: null, messages: [], versions: [] };
const DRAFTED = {
  revision: 1,
  draft: CONVEYOR,
  plant_id: null,
  messages: [message("user", "A conveyor."), message("assistant", "Review the I/O.")],
  versions: [],
};
const CONFIRMED = {
  ...DRAFTED,
  revision: 2,
  versions: [{ id: VERSION, spec: CONVEYOR, plant_id: null, created_at: TS }],
};
const done = (text: string, revision: number) =>
  `data: ${JSON.stringify({ type: "delta", text })}\n\ndata: ${JSON.stringify({ type: "done", revision })}\n\n`;

const agent = (page: Page) => page.getByRole("region", { name: "Agent", exact: true });
const box = (page: Page) => agent(page).getByRole("textbox", { name: /Describe|Message/ });
const confirm = (page: Page, n = 1) => page.getByRole("button", { name: `Confirm spec v${n}` });

const failure = (id: string, text: string) => ({
  scenario: "normal",
  id,
  text,
  failures: [{ start_ms: 2000, end_ms: 4050, message: "did not happen within 2000 ms" }],
});
const round = (n: number, change: Record<string, unknown> = {}) => ({
  round: n,
  program_id: programs[n % 2 ? 1 : 2].id,
  compile: { ok: true, diagnostics: [] },
  failures: [failure("A2", "The motor keeps running")],
  selected: false,
  ...change,
});

test("describe, answer, review, confirm: one press locks the version and starts the agent", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const asked = { ...CONVEYOR, open_questions: ["Is the stop button normally closed?"] };
  const api = await mockWorkspace(page, {
    empty: true,
    spec: EMPTY,
    replies: [
      {
        events: done("Review the I/O.", 1),
        then: { ...DRAFTED, draft: asked },
      },
      { events: done("Thank you.", 2), then: { ...DRAFTED, revision: 2 } },
    ],
  });
  await open(page);
  await expect(confirm(page)).toBeDisabled();
  await page.getByRole("button", { name: "Describe your process" }).click();
  await expect(box(page)).toBeFocused();
  await page.keyboard.type("A conveyor.");
  await page.keyboard.press("Control+Enter");

  await expect(page.getByRole("toolbar", { name: "Run" })).toContainText("Answer 1 question first");
  await agent(page).getByRole("textbox", { name: "Is the stop button" }).fill("Yes.");
  await agent(page).getByRole("button", { name: "Send answers" }).click();
  await expect(confirm(page)).toBeEnabled();
  expect(api.calls.messages[1]!.message).toBe("Is the stop button normally closed?\nYes.");
  expect(api.calls.messages[1]!.revision).toBe(1);

  await confirm(page).click();
  await expect(page.getByRole("button", { name: "Stop run" })).toBeVisible();
  expect(api.calls.runs).toHaveLength(1);
  await expect(page.getByRole("navigation", { name: "Stages" })).toContainText("v1 confirmed");

  // Followed live: what each round did comes from the API, the current step from the stream.
  await api.emit({ type: "round_started", round: 1 });
  await api.emit({ type: "tool_call", round: 1, tool: "render_ladder", arguments_summary: "" });
  await expect(agent(page).getByRole("list", { name: "Rounds" })).toContainText(
    "Writing the ladder",
  );
  await api.emit({ type: "tool_call", round: 1, tool: "compile_program", arguments_summary: "" });
  await expect(agent(page).getByRole("list", { name: "Rounds" })).toContainText("Compiling");
  api.setRounds([round(1)]);
  await api.emit({ type: "round_started", round: 2 });
  await expect(agent(page).getByRole("listitem", { name: "Round 1" })).toContainText(
    "1 check failed",
  );
});

test("an interrupted reply changes nothing and keeps the text to send again", async ({ page }) => {
  const api = await mockWorkspace(page, {
    empty: true,
    spec: EMPTY,
    replies: [
      { events: 'data: {"type":"delta","text":"Rev' },
      { events: done("Review the I/O.", 1), then: DRAFTED },
    ],
  });
  await open(page);
  await box(page).fill("A conveyor.");
  await agent(page).getByRole("button", { name: "Send" }).click();
  await expect(agent(page)).toContainText("The reply was interrupted. Nothing was changed.");
  await expect(box(page)).toHaveValue("A conveyor.");
  await agent(page).getByRole("button", { name: "Retry" }).click();
  await expect(agent(page).getByRole("button", { name: "Review the spec" })).toBeVisible();
  await expect(box(page)).toHaveValue("");
  expect(api.calls.messages).toHaveLength(2);
});

for (const [name, reply, words] of [
  ["AI paused", { events: 'data: {"type":"error","code":"ai_paused"}\n\n' }, "AI is paused"],
  [
    "budget used up",
    { events: 'data: {"type":"error","code":"budget_exhausted"}\n\n' },
    "Not enough AI budget is left this month.",
  ],
  [
    "an unverified email",
    { refuse: apiError(403, "email_not_verified", "Verify your email.") },
    "Verify your email to use the agent.",
  ],
] as const) {
  test(`${name}: says why, and the draft is unchanged`, async ({ page }) => {
    await mockWorkspace(page, { empty: true, spec: DRAFTED, replies: [reply] });
    await open(page);
    await box(page).fill("Add a lamp.");
    await agent(page).getByRole("button", { name: "Send" }).click();
    await expect(agent(page)).toContainText(words);
    await expect(agent(page)).toContainText("Your draft is unchanged.");
    await expect(box(page)).toHaveValue("Add a lamp.");
    await expect(confirm(page)).toBeEnabled();
  });
}

test("an input other than the E-stop can be normally closed", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const api = await mockWorkspace(page, { empty: true, spec: DRAFTED });
  await open(page);
  const role = page.getByRole("combobox", { name: "Role of START" });
  await role.click();
  await page.getByRole("option", { name: "Normally closed, 0 pressed" }).click();
  await expect(role).toHaveText("Normally closed, 0 pressed");
  await expect.poll(() => api.calls.patches.length).toBe(1);
  const [start, ...rest] = CONVEYOR.io;
  expect(api.calls.patches[0]!.draft).toEqual({
    ...CONVEYOR,
    io: [{ ...start, active: "low" }, ...rest],
  });
});

test("a cell with a problem is marked, and is not sent or confirmed", async ({ page }) => {
  const api = await mockWorkspace(page, { empty: true, spec: DRAFTED });
  await open(page);
  const address = page.getByRole("textbox", { name: "Address of MOTOR" });
  await address.fill("%IX0.9");
  await expect(address).toHaveAttribute("aria-invalid", "true");
  await expect(confirm(page)).toBeDisabled();
  await page.waitForTimeout(1200); // past the autosave delay
  expect(api.calls.patches).toEqual([]);

  await address.fill("%QX0.3");
  // A new name reaches the checks and scenarios that use it.
  await page.getByRole("textbox", { name: "Tag of %QX0.3" }).fill("belt");
  await expect(page.getByRole("textbox", { name: "A1, expression" })).toHaveValue(
    "eventually(BELT, within: 1s) after START",
  );
  await expect(page.getByText("Draft saved")).toBeVisible();
  const sent = api.calls.patches.at(-1)!.draft as typeof CONVEYOR;
  expect(sent.io[2]).toMatchObject({ tag: "BELT", address: 3 });
  await expect(confirm(page)).toBeEnabled();
});

test("a spec changed elsewhere is never overwritten without a choice", async ({ page }) => {
  const theirs = { ...DRAFTED, revision: 5, draft: { ...CONVEYOR, steps: ["Theirs."] } };
  const api = await mockWorkspace(page, { empty: true, spec: DRAFTED, specConflict: theirs });
  await open(page);
  const step = page.getByRole("textbox", { name: "Step 1" });
  await step.fill("Mine.");
  const dialog = page.getByRole("dialog", { name: "The spec changed elsewhere" });
  await expect(dialog.getByRole("button", { name: "Use the newer draft" })).toBeFocused();
  await page.keyboard.press("Escape"); // both drafts are kept until one is chosen
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Replace it with mine" }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();
  expect(api.calls.patches.at(-1)!.revision).toBe(5);
  await expect(step).toHaveValue("Mine.");
});

test("choosing a plant asks before it replaces the draft's I/O", async ({ page }) => {
  const api = await mockWorkspace(page, { empty: true, spec: DRAFTED });
  await open(page);
  await page.getByRole("combobox", { name: "Plant" }).click();
  await page.getByRole("option", { name: "Motor start-stop" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Use Motor start-stop?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("combobox", { name: "Plant" })).toHaveText("No plant");
  await page.getByRole("combobox", { name: "Plant" }).click();
  await page.getByRole("option", { name: "Motor start-stop" }).click();
  await dialog.getByRole("button", { name: "Use this plant" }).click();
  await expect.poll(() => api.calls.patches.at(-1)?.plant_id).toBe("motor-start-stop");
  await expect(page.getByText("From Motor start-stop").first()).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Tag of %QX0.0" })).toHaveCount(0);
});

test("a run refused after confirming leaves the version confirmed", async ({ page }) => {
  await mockWorkspace(page, {
    empty: true,
    spec: DRAFTED,
    refuseRun: apiError(429, "quota_exceeded", "A run is already active.", [
      { quota: "concurrent_runs", limit: 1, used: 1, resets_at: null },
    ]),
  });
  await open(page);
  await confirm(page).click();
  const bar = page.getByRole("toolbar", { name: "Run" });
  await expect(bar).toContainText("A run is already active");
  await expect(bar.getByRole("button", { name: "Generate and verify" })).toBeDisabled();
  await expect(bar).toContainText("v1 confirmed");
});

const CAPPED = {
  run: { status: "failed", failure_category: "assertions_failed", spec_version_id: VERSION },
  report: { provenance: { ...failedReport.provenance, stop_reason: "round_cap" } },
  rounds: [
    round(1, {
      compile: {
        ok: false,
        diagnostics: [{ severity: "error", line: 4, column: 1, message: "Unknown type BOOLE" }],
      },
      failures: [],
    }),
    round(2, { selected: true }),
  ],
  explanation: "The motor latches until STOP.",
};

test("the round cap is a failure in every place, with the best attempt to read", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockWorkspace(page, { spec: CONFIRMED, agentRun: CAPPED });
  await open(page);
  const words = "Stopped after 2 rounds. The best attempt still fails";
  await expect(agent(page)).toContainText(words);
  const second = agent(page).getByRole("listitem", { name: "Round 2" });
  await expect(second).toContainText("Kept");
  await expect(agent(page).getByRole("listitem", { name: "Round 1" })).toContainText(
    "Unknown type BOOLE",
  );
  await expect(agent(page).getByText("Passed")).toHaveCount(0);
  const said = agent(page).getByRole("region", { name: "The agent's explanation" });
  await expect(said).toContainText("Written by the model");
  await expect(said).toContainText("Draft — requires engineer review");

  await second.getByRole("button", { name: "Review changes" }).click();
  await expect(page.locator(".monaco-diff-editor")).toBeVisible();
  await expect(page.getByText(/^Changes from v/)).toBeVisible();

  await open(page, `/runs/${failedReport.run_id}`);
  const report = page.locator('[data-slot="verification-report"]');
  await expect(report).toHaveAttribute("data-status", "failed");
  await expect(report).toContainText(words);
  await expect(report).toContainText(CAPPED.explanation);
  await expectNoSidewaysOverflow(page);
});

test("AI paused during a run concludes nothing", async ({ page }) => {
  await mockWorkspace(page, {
    spec: CONFIRMED,
    agentRun: {
      run: { status: "error", failure_category: "ai_paused", program_id: null },
      report: { status: "error", failure_category: "ai_paused", program: null, scenarios: [] },
      rounds: [],
    },
  });
  await open(page);
  await expect(agent(page)).toContainText(
    "AI is paused by Zoralogic. Nothing is concluded about the program.",
  );
});

test("the keyboard moves between the spec and the program", async ({ page }) => {
  await mockWorkspace(page, { spec: DRAFTED });
  await open(page);
  await expect(editor(page).locator(".view-lines")).toBeVisible();
  await page.keyboard.press("Alt+Shift+Digit3");
  await expect(page.getByRole("table", { name: "Inputs" })).toBeVisible();
  await expect(editor(page)).toBeHidden();
  await page.keyboard.press("Control+Shift+Enter"); // confirms, as the bar's button would
  await expect(page.getByRole("button", { name: "Stop run" })).toBeVisible();
  await page.keyboard.press("Alt+Shift+Digit1");
  await expect(editor(page)).toBeVisible();
});

for (const width of [1440, 1100, 1024]) {
  test(`the spec is not cut off at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockWorkspace(page, { empty: true, spec: DRAFTED });
    await open(page);
    await expect(page.getByRole("table", { name: "Inputs" })).toBeVisible();
    await expect(confirm(page)).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysOverflow(page);
  });
}

test("a phone reads the conversation, the spec, the rounds and the report", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockWorkspace(page, { spec: CONFIRMED, agentRun: CAPPED });
  await open(page);
  await page.getByText("Conversation", { exact: true }).click();
  await expect(page.getByText("A conveyor.")).toBeVisible();
  await page.getByText(/^Spec/).first().click();
  await expect(page.getByText("Starts promptly")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expectNoSidewaysOverflow(page);
  await open(page, `/runs/${failedReport.run_id}`);
  await expect(page.getByRole("list", { name: "Rounds" })).toBeVisible();
  await expect(page.getByText(/Stopped after 2 rounds/).first()).toBeVisible();
  await expectNoSidewaysOverflow(page);
});

const ARCHIVED = "Archived projects are read-only. Restore it to edit or run.";

test("an archived project without a spec or a program says it is read-only", async ({ page }) => {
  await mockWorkspace(page, { archived: true, empty: true });
  await open(page);
  await expect(page.getByText("No spec yet", { exact: true })).toBeVisible();
  await expect(page.getByText(ARCHIVED)).toBeVisible();
});

test("an archived project keeps its spec to read", async ({ page }) => {
  await mockWorkspace(page, { archived: true, empty: true, spec: CONFIRMED });
  await open(page);
  await expect(page.getByText(ARCHIVED)).toBeVisible();
  await expect(page.getByRole("table", { name: "Inputs" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Confirm spec|Generate and verify/ })).toHaveCount(
    0,
  );
});
