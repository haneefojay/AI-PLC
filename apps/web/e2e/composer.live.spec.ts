import { API_URL, apiPost, expect, newVerifiedUser, signIn, test } from "./fixtures/auth";

// P10 uses the scripted model for the conversation, plant and program. The compiler,
// simulation, injected faults and reported outcome come from the actual run worker.
test.skip(
  !API_URL || !process.env.AIPLC_RUN_WORKER || !process.env.AIPLC_AI_FAKE,
  "Needs both workers, API and scripted model",
);
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 15000 });

test("review a sorting conveyor and verify the locked plant at level 2", async ({ page }) => {
  test.setTimeout(780_000);
  const user = await newVerifiedUser(page.request, "composer");
  await signIn(page, user.email, user.password);
  const created = await apiPost(page.request, "/v1/projects", { name: "Conveyor sorter" });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const project = `/projects/${id}`;
  const plant = `/api/v1${project}/plant`;
  const starts: unknown[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/v1/runs")) starts.push(r.postDataJSON());
  });
  await page.goto(project);
  await page.getByRole("combobox", { name: "Plant" }).click();
  await page.getByRole("option", { name: "Compose a plant" }).click();
  const agent = page.getByRole("region", { name: "Agent", exact: true });
  const box = agent.getByRole("textbox");
  await box.fill(
    "Sort items on a conveyor. START runs the belt, EYE controls DIVERT. ESTOP stops both.",
  );
  await box.press("Control+Enter");
  await expect(agent.getByRole("article", { name: "Agent's reply" })).toHaveCount(1);
  await box.fill("Yes. Latch until stopped.");
  await expect(agent.getByRole("button", { name: "Send" })).toBeEnabled();
  await box.press("Control+Enter");
  await page.getByRole("button", { name: "Confirm spec v1" }).click();
  const review = page.getByRole("region", { name: "Plant proposal" });
  const period = review.getByRole("spinbutton", { name: /BELT Period/ });
  await expect(period).toHaveValue("2", { timeout: 30000 });
  await expect(review).toContainText("Fixed safety rules · locked");
  await expect(review).toContainText("EYE");
  await expect(review).toContainText("DIVERT");
  const verify = page.getByRole("button", { name: "Confirm and verify" });
  await period.fill("0");
  await expect(verify).toBeDisabled();
  const save = page.waitForResponse(
    (r) => r.url().endsWith(plant) && r.request().method() === "PATCH",
  );
  await period.fill("1.6");
  expect((await save).status()).toBe(200);
  await page.reload();
  await expect(period).toHaveValue("1.6");
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(verify).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  expect(starts).toEqual([]);
  await page.setViewportSize({ width: 1440, height: 900 });
  const started = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/api/v1/runs"),
  );
  await verify.click();
  const response = await started;
  expect(response.status(), await response.text()).toBe(202);
  const run = await response.json();
  const locked = await (await page.request.get(plant)).json();
  expect(locked.status).toBe("confirmed");
  expect(locked.components[0].params.period_s).toBe(1.6);
  expect(starts).toEqual([
    expect.objectContaining({
      mode: "agent",
      spec_version_id: locked.spec_version_id,
      plant_id: locked.detail.definition.id,
    }),
  ]);
  expect(run.verification_level).toBe("composed_plant");
  expect(run.plant_version).toBe(locked.detail.version);
  await expect(review).toContainText("Plant confirmed");
  await expect(period).toHaveCount(0);
  await expect(agent.getByRole("listitem", { name: "Round 1", exact: true })).toContainText(
    "Passed",
    { timeout: 690_000 },
  );
  await page.goto(`${project}/runs/${run.id}`);
  const report = page.locator('[data-slot="verification-report"]').first();
  await expect(report).toHaveAttribute("data-status", "passed");
  await expect(report).toContainText("confirmed composed plant, level 2");
  await expect(report).toContainText("shared misunderstanding");
  await expect(report).toContainText("feedback-0");
  await expect(report).toContainText("emergency-0");
  await expect(page.locator('[data-stage="review"]')).toHaveAttribute("aria-disabled", "true");
  // A later proposal cannot change the evidence for this run.
  const newer = await apiPost(page.request, `/v1${project}/plant/propose`, {
    revision: locked.revision,
    spec_version_id: locked.spec_version_id,
  });
  expect(newer.status()).toBe(202);
  const pinned = page.waitForResponse((r) =>
    r.url().includes(`/${locked.spec_version_id}/bench?plant_id=${run.plant_id}`),
  );
  await page.goto(`/reports/${run.id}`);
  expect((await (await pinned).json()).version).toBe(locked.detail.version);
  await expect(report).toContainText("confirmed composed plant, level 2");
});
