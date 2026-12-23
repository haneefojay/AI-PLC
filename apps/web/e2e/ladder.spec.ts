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
import { print } from "./fixtures/pdf";
import { apiError } from "./fixtures/session";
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

test("recorded internal values light the timer; the ladder shows one moment", async ({ page }) => {
  await mockWorkspace(page, { ladder: true, timerSince: -5000 });
  await open(page);
  const timerBit = diagram(page).getByRole("button", {
    name: /^FEEDBACK_TMR\.Q, .*, on, passes power$/,
  });
  await expect(timerBit.first()).toBeVisible();
  await expect(diagram(page).getByRole("button", { name: /not recorded/ })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Power flow" })).not.toContainText("not recorded");
  await expect(flow(page)).toContainText("Run of v2 · normal · 0.00 s");
});

test("Show in ST waits for an editor that is still loading", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let holding = false;
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    const response = await route.fetch();
    if ((await response.text()).includes("monaco-scrollable-element")) {
      holding = true;
      await held;
    }
    await route.fulfill({ response });
  });
  await mockWorkspace(page, { ladder: true });
  await open(page);
  await diagram(page)
    .getByRole("button", { name: /^RUN_FB,/ })
    .click();
  await page
    .getByRole("region", { name: "Structured Text of the selected rung" })
    .getByRole("button", { name: "Show in ST" })
    .click();
  await expect(view(page, "ST")).toHaveAttribute("aria-pressed", "true");
  expect(holding).toBe(true);
  await expect(editor(page)).toHaveCount(0);

  release();
  await expect(page.getByText(/^Ln 16, Col 1$/)).toBeVisible();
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
  await page.emulateMedia({ media: "print", colorScheme: "dark" });
  // White paper also from the dark theme.
  for (const element of ["html", "body"])
    await expect(page.locator(element)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const sheet = page.locator(".ladder-print");
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Motor start/stop · motor_control · v2");
  await expect(sheet).toContainText("Draft — requires engineer review · Failed");
  await expect(sheet.getByText("%IX0.0").first()).toBeVisible();
  await expect(page.getByRole("toolbar", { name: "Run" })).toBeHidden();
  const pages = await print(page);
  expect(pages).toHaveLength(1);
  expect(pages[0]).toMatchObject({ width: 297, height: 210 });
  expect(pages[0].text).toContain("Page 1 of 1");
});

test("a long ladder prints on several pages without cutting a rung", async ({ page }) => {
  await mockWorkspace(page, { ladder: "wastewater" });
  await open(page);
  await expect(page.getByRole("group", { name: /^Ladder of / })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".ladder-print [data-rung]")).toHaveCount(22);
  const pages = await print(page);
  expect(pages.length).toBeGreaterThan(2);
  pages.forEach((sheet, i) => {
    expect(sheet).toMatchObject({ width: 297, height: 210 });
    expect(sheet.text).toContain("Draft — requires engineer review");
    expect(sheet.text).toContain(`Page ${i + 1} of ${pages.length}`);
  });
  // Printable: 210 mm less the margins of 12 mm and 16 mm. A taller rung would have to be cut.
  const tallest = await page
    .locator(".ladder-print .ladder-rung")
    .evaluateAll((all) => Math.max(...all.map((el) => el.getBoundingClientRect().height)));
  expect((tallest / 96) * 25.4).toBeLessThan(182);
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

const panel = (page: Page) => page.getByRole("region", { name: "Edit the ladder" });
const timer = (page: Page) =>
  diagram(page).getByRole("button", { name: /^FEEDBACK_TMR, on-delay timer/i });

async function changePreset(page: Page, text: string) {
  await timer(page).click();
  const preset = panel(page).getByRole("textbox", { name: "Preset FEEDBACK_TMR" });
  await preset.fill(text);
  await preset.press("Enter");
}

test("a preset edit is previewed, saved as a ladder version, and not verified", async ({
  page,
}) => {
  const api = await mockWorkspace(page, { ladder: true });
  await open(page);
  await changePreset(page, "3 s");
  await expect(panel(page)).toContainText("1 edit not saved");
  const strip = page.getByRole("region", { name: "Structured Text of the selected rung" });
  await expect(strip).toContainText("T#2000ms");
  await expect(strip).toContainText("T#3000ms");
  await expect(flow(page)).toHaveText("Edited since it was saved. Run it to see its power flow.");

  // The text cannot be edited at the same time, and says why.
  await view(page, "ST").click();
  await expect(page.getByText(/The ladder has edits that are not saved/)).toBeVisible();
  await view(page, "Ladder").click();

  await panel(page).getByRole("button", { name: "Save version" }).click();
  await expect(page.getByText("Saved as v3").first()).toBeVisible();
  expect(api.calls.kinds).toEqual(["ladder"]);
  await expect(panel(page)).not.toContainText("not saved");
  await expect(flow(page).locator("..")).toContainText("Not verified");
  await expect(flow(page)).toHaveText("The last run verified v2, not this program.");
  await view(page, "ST").click();
  await expect(editor(page)).toContainText("T#3000ms");
});

test("Run saves the ladder edits first and runs that version", async ({ page }) => {
  const api = await mockWorkspace(page, { ladder: true });
  await open(page);
  await changePreset(page, "3 s");
  await expect(panel(page)).toContainText("1 edit not saved");
  await runButton(page).click();
  await expect(page.getByRole("button", { name: "Stop run" })).toBeVisible();
  expect(api.calls.kinds).toEqual(["ladder"]);
  expect(api.calls.ran).toHaveLength(1);
  expect(api.calls.ran[0]).not.toBe(failedRun.program_id);
  await expect(diagram(page)).toBeVisible();
});

test("a refused edit is shown at its rung and cannot be saved or run", async ({ page }) => {
  await mockWorkspace(page, {
    ladder: true,
    refuseLadder: apiError(422, "validation_error", "The ladder has problems.", [
      { rung: "feedback_time", path: "rungs[1].block.preset_ms", message: "Too long.", type: "x" },
    ]),
  });
  await open(page);
  await changePreset(page, "3 s");
  await expect(panel(page).getByRole("alert")).toContainText("feedback_time: Too long.");
  await expect(panel(page).getByRole("button", { name: "Save version" })).toBeDisabled();
  await expect(runButton(page)).toBeDisabled();
  await panel(page).getByRole("button", { name: "Discard" }).click();
  await expect(panel(page).getByRole("alert")).toHaveCount(0);
  await expect(runButton(page)).toBeEnabled();
});

test("the ladder cannot be edited while the ST has edits", async ({ page }) => {
  await mockWorkspace(page, { ladder: true });
  await open(page);
  await view(page, "ST").click();
  await typeAtStart(page, "x");
  await view(page, "Ladder").click();
  await timer(page).click();
  await expect(panel(page)).toContainText("The ST has edits.");
  await expect(panel(page).getByRole("textbox")).toHaveCount(0);
});
