import { expect, test, type Page } from "@playwright/test";

import {
  editor,
  expectNoSidewaysOverflow,
  LADDER_SOURCE,
  mockWorkspace,
  open,
  PROJECT,
  runButton,
  typeAtStart,
} from "./fixtures/workspace";
import failedRun from "./fixtures/runs/failed-run.json";

// The ladder view (frontend roadmap F6, design spec §15) against a mocked API: the motor's ladder,
// compiled by the real compiler, and a recorded trace of that plant.

const diagram = (page: Page) => page.getByRole("group", { name: /^Ladder of motor_control/ });
const flow = (page: Page) => page.getByTestId("ladder-flow");
const view = (page: Page, name: string) =>
  page.getByRole("group", { name: "View" }).getByRole("button", { name, exact: true });

test("a ladder program opens on its ladder, with the recorded power flow", async ({ page }) => {
  await mockWorkspace(page, { ladder: true });
  await open(page);
  await expect(diagram(page)).toBeVisible();
  await expect(view(page, "Ladder")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Draft — requires engineer review").first()).toBeVisible();

  // The dock is on Assertions: the trace is read all the same.
  await expect(flow(page)).toContainText("Run of v2 · normal · 0.00 s");
  await expect(
    diagram(page).getByRole("button", { name: /^STOP_PB, .*, off, passes power$/ }),
  ).toBeVisible();
  // The timer is inside the program: this run did not record it, and that is never "off".
  await expect(page.getByRole("list", { name: "Power flow" })).toContainText(
    "not recorded in this run",
  );
  await expect(
    diagram(page).getByRole("button", { name: /^FEEDBACK_TMR\.Q, .*, not recorded$/ }),
  ).toBeVisible();
  await expectNoSidewaysOverflow(page);
});

test("one selection for the ladder, the strip and the text", async ({ page }) => {
  await mockWorkspace(page, { ladder: true });
  await open(page);
  await diagram(page)
    .getByRole("button", { name: /^RUN_FB,/ })
    .click();
  const strip = page.getByRole("region", { name: "Structured Text of the selected rung" });
  await expect(strip).toContainText("feedback_time · lines 16–17");
  await expect(strip).toContainText("FEEDBACK_TMR(IN := MOTOR AND NOT RUN_FB");

  await strip.getByRole("button", { name: "Show in ST" }).click();
  await expect(editor(page).locator(".st-line-rung")).toHaveCount(2);
  await expect(page.getByText(/^Ln 16, Col 1$/)).toBeVisible();

  // The text cursor in another rung selects that rung in the ladder.
  await editor(page).getByText("FAULT := (FEEDBACK_TMR.Q OR FAULT)").click();
  await page.keyboard.press("Alt+Shift+Digit4");
  await expect(strip).toContainText("fault_latch · lines 19–20");

  // The strip stays closed on the next visit.
  await strip.getByRole("button", { name: "Structured Text" }).click();
  await expect(strip.getByRole("group", { name: "Lines" })).toBeHidden();
  await page.reload();
  await expect(diagram(page)).toBeVisible();
  await expect(strip.getByRole("button", { name: "Structured Text" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("editing the ST says what is lost, until the text is the same again", async ({ page }) => {
  await mockWorkspace(page, { ladder: true });
  await open(page);
  await view(page, "ST").click();
  await typeAtStart(page, "x");
  const notice = page.getByText(/creates an ST version without a ladder view/);
  await expect(notice).toContainText("Ladder version v2 stays in the history.");
  await view(page, "Ladder").click();
  await expect(page.getByText(/The ST has edits that this ladder does not show/)).toBeVisible();
  await view(page, "ST").click();
  await editor(page).locator(".view-lines").click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("Delete");
  await expect(notice).toBeHidden();
});

test("an unchanged ladder program is run and saved as itself", async ({ page }) => {
  const api = await mockWorkspace(page, { ladder: true });
  await open(page);
  await expect(diagram(page)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("Already saved as v2")).toBeVisible();
  expect(api.calls.kinds).toEqual(["ladder"]);
  await runButton(page).click();
  await expect(page.getByRole("button", { name: "Stop run" })).toBeVisible();
  expect(api.calls.kinds).toEqual(["ladder"]); // not saved again
  expect(api.calls.ran).toEqual([failedRun.program_id]);
});

test("a run of another program lends no power flow", async ({ page }) => {
  const api = await mockWorkspace(page, { ladder: true });
  await open(page);
  await view(page, "ST").click();
  await typeAtStart(page, "(* new *) ");
  await runButton(page).click();
  await expect(page.getByRole("button", { name: "Stop run" })).toBeVisible();
  expect(api.calls.kinds).toEqual(["st"]);
  await expect(view(page, "Ladder")).toHaveCount(0); // the new version is ST
  await open(page, `?version=${failedRun.program_id}`);
  await expect(diagram(page)).toBeVisible();
  await expect(flow(page)).toHaveText("The last run verified v3, not this program.");
});

test("an ST program has no ladder view", async ({ page }) => {
  await mockWorkspace(page);
  await open(page);
  await expect(view(page, "ST")).toBeVisible();
  await expect(view(page, "Ladder")).toHaveCount(0);
  await page.keyboard.press("Alt+Shift+Digit4");
  await expect(editor(page)).toBeVisible();
});

test("the run route shows the ladder it verified, also in a narrow window", async ({ page }) => {
  await mockWorkspace(page, { ladder: true });
  await open(page, `/runs/${failedRun.id}`);
  await page.getByRole("tab", { name: "Ladder" }).click();
  await expect(flow(page)).toContainText("Run of v2 · normal");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("region", { name: "Ladder" })).toBeVisible();
  await expect(diagram(page)).toBeVisible();
});

test("the ladder works from the keyboard", async ({ page }) => {
  await mockWorkspace(page, { ladder: true });
  await open(page);
  await diagram(page)
    .getByRole("button", { name: /^Rung 1/ })
    .focus();
  await page.keyboard.press("ArrowRight");
  await expect(diagram(page).getByRole("button", { name: /^START_PB,/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("region", { name: "Structured Text of the selected rung" }),
  ).toContainText("feedback_time");
  await page.keyboard.press("-");
  await expect(page.getByRole("button", { name: "90 %" })).toBeVisible();
});

test("prints on A4 landscape, alone and with the draft label", async ({ page }) => {
  await mockWorkspace(page, { ladder: true });
  await open(page);
  await expect(diagram(page)).toBeVisible();
  await page.emulateMedia({ media: "print" });
  const sheet = page.locator(".ladder-print");
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Motor start/stop · motor_control · v2");
  await expect(sheet).toContainText("Draft — requires engineer review · Failed");
  await expect(sheet.getByText("%IX0.0").first()).toBeVisible();
  await expect(page.getByRole("toolbar", { name: "Run" })).toBeHidden();
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  expect(pdf).toMatch(/\/MediaBox \[0 0 84[12][.\d]* 59[45][.\d]*\]/);
  expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1);
});

test("the recorded text and the open project stay as they were", async ({ page }) => {
  const api = await mockWorkspace(page, { ladder: true });
  await open(page);
  await expect(diagram(page)).toBeVisible();
  await view(page, "ST").click();
  await expect(editor(page)).toContainText("motor_control");
  expect(LADDER_SOURCE).toContain("motor_control");
  expect(api.calls.puts).toEqual([]); // looking at a ladder saves nothing
  expect(page.url()).toContain(`/projects/${PROJECT}`);
});
