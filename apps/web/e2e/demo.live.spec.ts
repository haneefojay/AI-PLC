import { API_URL, apiPost, expect, newVerifiedUser, signIn, test } from "./fixtures/auth";

// Roadmap F7: the whole wastewater flow of docs/guides/demo.md against the real API, run worker and
// sandbox pair, with the scripted model (`AIPLC_AI_FAKE`): describe, confirm, a first program that
// fails its named check, the repair that passes, the report and the benchmark page. Two rounds of
// ten scenarios in real time: about ten minutes.

test.skip(!API_URL, "AIPLC_API_URL is not set: no API to test against");
test.skip(!process.env.AIPLC_RUN_WORKER, "AIPLC_RUN_WORKER is not set: no run worker");
test.skip(!process.env.AIPLC_AI_FAKE, "AIPLC_AI_FAKE is not set: no scripted model");
test.setTimeout(1_200_000);
test.use({ actionTimeout: 15_000, viewport: { width: 1440, height: 900 } });
const RUN_TIMEOUT = 1_100_000;

test("describe the wastewater plant, get it repaired and verified, and read its report", async ({
  page,
}) => {
  // The demonstration must run offline: nothing may be asked of another host.
  const outside = new Set<string>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== "localhost")
      outside.add(url.hostname);
  });

  const owner = await newVerifiedUser(page.context().request, "demo");
  await signIn(page, owner.email, owner.password);
  const created = await apiPost(page.request, "/v1/projects", { name: "Treatment demo" });
  expect(created.status(), await created.text()).toBe(201);
  const { id: project } = (await created.json()) as { id: string };

  // Describe, answer the one question, review and confirm.
  await page.goto(`/projects/${project}`);
  const agent = page.getByRole("region", { name: "Agent", exact: true });
  await page.getByRole("combobox", { name: "Plant" }).click();
  await page.getByRole("option", { name: /wastewater/i }).click();
  const box = agent.getByRole("textbox");
  await box.fill(
    "Treat wastewater in batches: feed, aerate, settle, decant and desludge. The first attempt fails.",
  );
  await box.press("Control+Enter");
  await expect(agent.getByRole("article", { name: "Agent's reply" })).toHaveCount(1);
  await box.fill("Yes, it runs until it is stopped.");
  await expect(agent.getByRole("button", { name: "Send" })).toBeEnabled();
  await box.press("Control+Enter");
  await expect(agent.getByRole("button", { name: "Review the spec" })).toBeVisible();

  const begun = Date.now();
  const response = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/api/v1/runs"),
  );
  await page.getByRole("button", { name: "Confirm spec v1", exact: true }).click();
  const { id: run } = (await (await response).json()) as { id: string };

  // Round 1 fails the named check, round 2 passes.
  const round = (n: number) => agent.getByRole("listitem", { name: `Round ${n}`, exact: true });
  await expect(round(1)).toContainText("A15", { timeout: RUN_TIMEOUT });
  await expect(round(2)).toContainText("Passed", { timeout: RUN_TIMEOUT });
  test.info().annotations.push({
    type: "confirm to verified (scripted model, two rounds)",
    description: `${Math.round((Date.now() - begun) / 1000)} s`,
  });
  await expect(agent.getByText("Scripted model", { exact: true })).toBeVisible();

  // The report: the verdict from the checks, and plainly no AI model's work.
  // Opened again from its own page: the replay of its long history must not freeze it.
  await page.goto(`/projects/${project}/runs/${run}`);
  await page.getByRole("link", { name: "Open report page" }).click({ timeout: 10_000 });
  await expect(page).toHaveURL(new RegExp(`/reports/${run}$`));
  const report = page.getByRole("article", { name: "Verification report" });
  await expect(report).toHaveAttribute("data-status", "passed");
  await expect(report).toContainText("level 3");
  await expect(report).toContainText("Draft — requires engineer review");
  await expect(report).toContainText("not the work of an AI model");
  await expect(report.locator("li[data-outcome='passed']")).toHaveCount(10);
  const drawing = page.locator('[data-slot="plant-view"]');
  await expect(drawing).toHaveAccessibleName(/Sand and carbon filter, not simulated\.$/);
  await expect(page.getByTestId("plant-changed")).toHaveCount(0);
  await expect(page.getByTestId("ladder-flow")).toContainText("This run");
  await expect(page.getByRole("list", { name: /^Structured Text of v2/ })).toBeVisible();

  // Nothing is published with a scripted model, so the benchmark page has no result to show.
  await page.getByRole("link", { name: "Benchmark" }).click();
  await expect(page.getByRole("heading", { name: "No benchmark result yet" })).toBeVisible();

  expect([...outside]).toEqual([]);
});
