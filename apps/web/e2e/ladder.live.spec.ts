import { readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import { API_URL, apiPost, expect, newVerifiedUser, signIn, test } from "./fixtures/auth";
import { savedProgram, saveBoth, words } from "./fixtures/exports";

// Roadmap F6 against the real API, run worker and sandbox pair: a ladder edit is saved as a new
// version, run, and its power flow is shown from what the PLC held, live and stored.

test.skip(!API_URL, "AIPLC_API_URL is not set: no API to test against");
test.skip(!process.env.AIPLC_RUN_WORKER, "AIPLC_RUN_WORKER is not set: no run worker");
test.setTimeout(300_000);

const GOLDEN = JSON.parse(
  readFileSync(
    path.resolve(__dirname, "../../../plants/motor-start-stop/golden.ladder.json"),
    "utf8",
  ),
);

const diagram = (page: Page) => page.getByRole("group", { name: /^Ladder of motor_control/ });

test("edit a preset, run it, and see its power flow live and stored", async ({ page }) => {
  const owner = await newVerifiedUser(page.context().request, "ladder");
  await signIn(page, owner.email, owner.password);
  const created = await apiPost(page.context().request, "/v1/projects", { name: "Motor ladder" });
  const project = ((await created.json()) as { id: string }).id;
  const saved = await apiPost(page.context().request, `/v1/projects/${project}/programs`, {
    source_kind: "ladder",
    ladder: GOLDEN,
  });
  expect(saved.status(), await saved.text()).toBe(201);
  await page.addInitScript(
    (key) => localStorage.setItem(key, "motor-start-stop"),
    `zoralogic-plant:${project}`,
  );
  await page.goto(`/projects/${project}`);
  await page
    .getByRole("group", { name: "Centre view" })
    .getByRole("button", { name: "Program" })
    .click();

  await diagram(page)
    .getByRole("button", { name: /^FEEDBACK_TMR, on-delay timer/i })
    .click();
  const panel = page.getByRole("region", { name: "Edit the ladder" });
  const preset = panel.getByRole("textbox", { name: "Preset FEEDBACK_TMR" });
  await preset.fill("1.9 s");
  await preset.press("Enter");
  await expect(panel).toContainText("1 edit not saved");

  const running = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/api/v1/runs"),
  );
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const { id } = (await (await running).json()) as { id: string };

  // Live: the timer bit is lit from the PLC, so nothing is "not recorded".
  const legend = page.getByRole("list", { name: "Power flow" });
  const timerBit = diagram(page).getByRole("button", { name: /^FEEDBACK_TMR\.Q, .*, (on|off),/ });
  await expect(timerBit.first()).toBeVisible({ timeout: 120_000 });
  await expect(legend).not.toContainText("not recorded");

  await expect(page.getByTestId("status-run")).toContainText("Passed", { timeout: 200_000 });
  await expect(page.getByTestId("ladder-flow")).toContainText("Run of v2");
  await expect(timerBit.first()).toBeVisible();
  await expect(legend).not.toContainText("not recorded");

  const record = await page.request.get(
    `/api/v1/runs/${id}/internal-values?scenario=feedback-lost`,
  );
  expect(record.status()).toBe(200);
  const { values } = (await record.json()) as { values: { name: string; values: unknown[] }[] };
  const recorded = (name: string) => values.find((v) => v.name === name)?.values ?? [];
  // Q itself is on for one 20 ms scan here, which a read every 50 ms may miss (spec §4).
  expect(Math.max(...(recorded("FEEDBACK_TMR.ET") as number[]))).toBeGreaterThan(1700);
  expect(recorded("FAULT")).toContain(true);

  // The ladder program is exported as the Structured Text that ran, and the dialog says so.
  await page.getByRole("button", { name: "More editor actions" }).click();
  await page.getByRole("menuitem", { name: "Export v2…" }).click();
  const { dialog, st, xml } = await saveBoth(page, 2);
  await expect(dialog).toContainText("The ladder is not in them.");
  const { sha256 } = (await (await page.request.get(`/api/v1/runs/${id}/report`)).json()).program;
  expect(savedProgram(st.text).sha256).toBe(sha256);
  for (const { text } of [st, xml]) expect(words(text)).toContain("PASSED. 3 of 3 scenarios");
  expect(xml.text).not.toMatch(/<(LD|contact|coil)\b/);
});
