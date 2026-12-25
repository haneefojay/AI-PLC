import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { apiPost, expect, newVerifiedUser, signIn, test, totp } from "./fixtures/auth";

// Opt-in only. The separate site server must already be running on loopback.
// Use a fresh simulation site and the B9 test plant, never an installed rig.
const lab = process.env.AIPLC_F9_LAB;
test.skip(!lab, "Requires the isolated simulated motor site");
test.setTimeout(240_000);

test("request a verified motor program, approve on site, stop and read the audit", async ({
  page,
  baseURL,
}) => {
  page.setDefaultTimeout(15000);
  expect(new URL(baseURL!).hostname).toBe("localhost");
  const profile = JSON.parse(readFileSync(path.join(lab!, "profile.json"), "utf8"));
  expect(profile.board.type).toBe("simulated");
  expect(profile.plant).toBe("motor-start-stop");
  const account = await newVerifiedUser(page.request, "site");
  await signIn(page, account.email, account.password);
  const site = await (await page.request.get("/api/v1/site")).json();
  expect(site).toMatchObject({ site_id: "f9-simulation", on_site: true, target_id: null });
  const project = await apiPost(page.request, "/v1/projects", { name: "Motor bench" });
  expect(project.status()).toBe(201);
  const { id } = await project.json();
  const program = await apiPost(page.request, "/v1/projects/" + id + "/programs", {
    source_kind: "st",
    source: readFileSync(path.join(lab!, "motor.st"), "utf8"),
  });
  expect(program.ok(), await program.text()).toBe(true);
  const version = await program.json();
  const started = await page.request.post("/api/v1/runs", {
    headers: { Origin: new URL(baseURL!).origin, "Idempotency-Key": randomUUID() },
    data: { program_id: version.id, plant_id: profile.plant, mode: "manual", seed: 0 },
  });
  expect(started.ok(), await started.text()).toBe(true);
  const run = await started.json();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Add an authenticator app" }).click();
  const secret = (
    await page
      .locator("code")
      .filter({ hasText: /^[A-Z2-7 ]+$/ })
      .innerText()
  ).replace(/\s/g, "");
  await page.getByLabel("Code from the app").fill(totp(secret));
  await page.getByRole("button", { name: "Turn on" }).click();
  const recovery = (
    await page
      .getByRole("list", { name: "Recovery codes" })
      .getByRole("listitem")
      .first()
      .innerText()
  ).trim();
  await page.getByRole("button", { name: "I have saved these codes" }).click();
  await expect
    .poll(
      async () => {
        const data = await (await page.request.get("/api/v1/runs/" + run.id)).json();
        if (["error", "failed", "cancelled", "timed_out"].includes(data.status))
          throw new Error(data.status + " " + data.failure_category);
        return data.status;
      },
      { timeout: 160000 },
    )
    .toBe("passed");
  await page.goto("/targets");
  await page.getByText("Register a target", { exact: true }).click();
  await page.getByLabel("Target profile").fill(JSON.stringify(profile));
  await page.getByRole("button", { name: "Register target" }).click();
  await expect(page.getByText("Simulated board").first()).toBeVisible();
  await page.goto("/projects/" + id + "/runs/" + run.id);
  await expect(page.getByRole("heading", { name: "Verification report" })).toBeVisible();
  await page.getByRole("button", { name: /Review & approve/ }).click();
  await expect(page).toHaveURL("/deployments?run=" + run.id);
  await page.getByRole("combobox", { name: "Target" }).click();
  await page.getByRole("option", { name: /Motor bench/ }).click();
  await page.getByRole("button", { name: "Request deployment" }).click();
  await page.getByRole("button", { name: "Review & approve" }).click();
  const dialog = page.getByRole("alertdialog");
  const stepUp = page.getByRole("dialog", { name: "Confirm it's you" });
  await expect(dialog.or(stepUp)).toBeVisible();
  if (await stepUp.isVisible()) {
    await stepUp.getByRole("button", { name: "Use a recovery code instead" }).click();
    await stepUp.getByLabel("Recovery code").fill(recovery);
    await stepUp.getByRole("button", { name: "Confirm", exact: true }).click();
  }
  await expect(dialog.getByText("Simulated board")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("checkbox").check();
  await dialog.getByLabel("Type the program name").fill("motor_control");
  await dialog.getByLabel("Type version").fill(String(version.version));
  const stop = page.getByRole("button", { name: /Stop rig/ }).first();
  let stopped = false;
  try {
    await dialog.getByRole("button", { name: "Approve and deploy" }).click();
    await expect(page.getByText("running", { exact: true }).first()).toBeVisible({
      timeout: 60000,
    });
    await stop.click();
    await expect(page.getByText("stopped", { exact: true }).first()).toBeVisible({
      timeout: 20000,
    });
    stopped = true;
    await expect(page.getByText("deployment · approved", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("deployment · stopped", { exact: true }).first()).toBeVisible();
  } finally {
    const deploymentId = new URL(page.url()).searchParams.get("id");
    if (!stopped && deploymentId)
      await apiPost(page.request, "/v1/deployments/" + deploymentId + "/stop");
  }
});
