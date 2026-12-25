import { expect, test, type Page } from "@playwright/test";
import { apiError, me, mockSignedIn, USER_ID } from "./fixtures/session";

async function setup(
  page: Page,
  { local = true, admin = true, status = "requested", passed = true, expired = false } = {},
) {
  await mockSignedIn(page, { mfaEnabled: true });
  if (!admin) {
    const account = me();
    account.memberships[0].role = "member";
    await page.route("**/api/v1/me", (route) => route.fulfill({ json: account }));
  }
  const now = new Date().toISOString();
  const person = { user_id: USER_ID, display_name: "Ada Okafor" };
  const d = {
    id: "d1",
    project_id: "p1",
    target_id: "t1",
    target_name: "Wastewater rig",
    target_version: 3,
    board_type: "simulated",
    program_id: "pr1",
    program_name: "wastewater_control",
    program_version: 7,
    program_sha256: "a".repeat(64),
    run_id: "r1",
    status,
    requested_at: now,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
    requested_by: person,
    history: [],
  };
  const profile = { name: d.target_name, plant: "wastewater-rig", board: { type: "simulated" } };
  const calls: string[] = [];
  await page.route("**/api/v1/site", (r) =>
    r.fulfill({ json: { site_id: "demo", on_site: local, target_id: d.target_id } }),
  );
  await page.route("**/api/v1/audit?*", (r) =>
    r.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/runs/r1", (r) =>
    r.fulfill({
      json: {
        id: "r1",
        project_id: d.project_id,
        plant_id: profile.plant,
        program_id: d.program_id,
        program_sha256: d.program_sha256,
        scripted: false,
        status: passed ? "passed" : "failed",
        verification_level: "reference_plant",
      },
    }),
  );
  await page.route("**/api/v1/targets", (r) =>
    r.fulfill({
      json: {
        items: [
          {
            id: "t1",
            version: 3,
            profile,
            profile_sha256: d.program_sha256,
            site_id: "demo",
            blank_values: ["ESTOP.pin"],
            changed_by: person,
            created_at: now,
          },
        ],
        next_cursor: null,
      },
    }),
  );
  await page.route("**/api/v1/targets/t1/status", (r) =>
    r.fulfill({
      json: {
        checked_at: now,
        stale: true,
        board_type: "simulated",
        runtime: "running",
        runtime_version: "4.4.1",
        program: "deployed",
        board: "no_signal",
      },
    }),
  );
  await page.route("**/api/v1/deployments**", (r) => {
    const url = new URL(r.request().url());
    const action = url.pathname.split("/").pop();
    if (r.request().method() === "POST") calls.push(action!);
    if (action === "approval-token")
      return r.fulfill({
        json: {
          deployment: d,
          profile,
          replaces: { ...d, program_version: 6 },
          same_person: true,
          token: "one-use",
          expires_at: new Date(Date.now() + (expired ? -1000 : 300000)).toISOString(),
        },
      });
    if (action === "approve") return r.fulfill(apiError(409, "approval_changed", "Changed."));
    if (action === "stop")
      return r.fulfill({
        status: 202,
        json: { ...d, stop_state: "requested", stop_requested_at: now },
      });
    if (action === "deployments" && r.request().method() === "POST")
      return r.fulfill(
        apiError(422, "not_deployable", "Incompatible.", [
          { reason: "plant_changed", message: "The plant has changed." },
        ]),
      );
    return r.fulfill({ json: action === "deployments" ? { items: [d], next_cursor: null } : d });
  });
  return calls;
}

test("approval focuses Cancel, names the replacement and requires a fresh review after a conflict", async ({
  page,
}) => {
  const calls = await setup(page);
  await page.goto("/deployments?id=d1");
  const review = page.getByRole("button", { name: "Review & approve" });
  await review.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(dialog.getByText(/replaces wastewater_control v6/)).toBeVisible();
  await expect(dialog.getByText(/own request/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(review).toBeFocused();
  await review.click();
  const approve = dialog.getByRole("button", { name: "Approve and deploy" });
  await dialog.getByLabel("Type the program name").fill("WASTEWATER_CONTROL");
  await dialog.getByLabel("Type version").fill("7");
  await dialog.getByRole("checkbox").check();
  await expect(approve).toBeDisabled();
  await dialog.getByLabel("Type the program name").fill("wastewater_control");
  await expect(approve).toBeEnabled();
  await page.keyboard.press("Enter");
  expect(calls).toEqual(["approval-token", "approval-token"]);
  await approve.click();
  await expect(dialog.getByText(/review changed or expired/)).toBeVisible();
  await expect(approve).toBeDisabled();
});

for (const [name, opts, words] of [
  ["off site", { local: false }, /unavailable off site/],
  ["ordinary member", { admin: false }, /owner or administrator must approve/],
] as const) {
  test("no approval for " + name, async ({ page }) => {
    const calls = await setup(page, opts);
    await page.goto("/deployments?id=d1");
    await expect(page.getByText(words)).toBeVisible();
    await expect(page.getByRole("button", { name: "Review & approve" })).toHaveCount(0);
    expect(calls).toEqual([]);
  });
}

test("a review with a different program hash cannot be approved", async ({ page }) => {
  const calls = await setup(page);
  await page.route("**/api/v1/runs/r1", async (route) => {
    await route.fulfill({
      json: {
        id: "r1",
        project_id: "p1",
        plant_id: "wastewater-rig",
        program_id: "pr1",
        status: "passed",
        scripted: false,
        verification_level: "reference_plant",
        program_sha256: "b".repeat(64),
      },
    });
  });
  await page.goto("/deployments?id=d1");
  await page.getByRole("button", { name: "Review & approve" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText(/Cannot confirm the verified program/)).toBeVisible();
  await dialog.getByRole("checkbox").check();
  await dialog.getByLabel("Type the program name").fill("wastewater_control");
  await dialog.getByLabel("Type version").fill("7");
  await expect(dialog.getByRole("button", { name: "Approve and deploy" })).toBeDisabled();
  expect(calls).toEqual(["approval-token"]);
});

test("expired reviews cannot submit", async ({ page }) => {
  await setup(page, { expired: true });
  await page.goto("/deployments?id=d1");
  await page.getByRole("button", { name: "Review & approve" }).click();
  await expect(page.getByText(/Review expired/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve and deploy" })).toBeDisabled();
});

test("unverified runs have no request action", async ({ page }) => {
  await setup(page, { passed: false });
  await page.goto("/deployments?run=r1");
  await expect(page.getByText(/Only a passed run/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Request deployment" })).toHaveCount(0);
});

test("server explains incompatibility even on a passed run", async ({ page }) => {
  await setup(page);
  await page.goto("/deployments?run=r1");
  await page.getByRole("combobox", { name: "Target" }).click();
  await page.getByRole("option", { name: /Wastewater rig/ }).click();
  await page.getByRole("button", { name: "Request deployment" }).click();
  await expect(page.getByText("The plant has changed.")).toBeVisible();
});

test("off-site stop remains available on a phone and warns after ten seconds", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const calls = await setup(page, { admin: false, local: false, status: "running" });
  await page.goto("/deployments?id=d1");
  await expect(page.getByText(/may still be running/)).toBeVisible();
  await page.getByRole("button", { name: /Stop rig/ }).click();
  await expect(page.getByText(/Waiting for stop/)).toBeVisible();
  expect(calls).toEqual(["stop"]);
  await expect(page.getByText(/Stop unconfirmed/)).toBeVisible({ timeout: 13000 });
});

for (const width of [1440, 1024, 390]) {
  test("target details and audit fit " + width + "px", async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await setup(page);
    await page.goto("/targets");
    await expect(page.getByText(/No board signal/)).toBeVisible();
    await expect(page.getByText(/Deployment blocked/)).toHaveCount(0);
    await expect(page.getByText(/Change target profile/)).toHaveCount(width < 1024 ? 0 : 1);
    expect(await page.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await page.goto("/deployments?id=d1");
    await expect(page.getByRole("heading", { name: "Audit trail" })).toBeVisible();
    expect(await page.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  });
}

test("a fresh code is required even if the site initially allowed review", async ({ page }) => {
  await setup(page);
  let proved = false;
  await page.route("**/api/v1/deployments/d1/approval-token", (route) =>
    proved ? route.fallback() : route.fulfill(apiError(403, "mfa_required", "Enter a code.")),
  );
  await page.route("**/api/v1/auth/reauthenticate", (route) => {
    proved = true;
    return route.fulfill({ status: 204 });
  });
  await page.goto("/deployments?id=d1");
  await page.getByRole("button", { name: "Review & approve" }).click();
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await page.getByLabel("Authentication code").fill("123456");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
});

for (const [code, message] of [
  ["off_site", /Approval refused/],
  ["mfa_setup_required", /Set up an authenticator/],
] as const) {
  test("handles " + code + " at token issuance", async ({ page }) => {
    await setup(page);
    await page.route("**/api/v1/deployments/d1/approval-token", (route) =>
      route.fulfill(apiError(403, code, "Denied.")),
    );
    await page.goto("/deployments?id=d1");
    await page.getByRole("button", { name: "Review & approve" }).click();
    await expect(page.getByText(message)).toBeVisible();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  });
}

test("the log still offers stop if the selected deployment fails to load", async ({ page }) => {
  const calls = await setup(page, { local: false, status: "running" });
  await page.route("**/api/v1/deployments/d1", (r) =>
    r.fulfill(apiError(503, "unavailable", "Temporarily unavailable.")),
  );
  await page.goto("/deployments?id=d1");
  await expect(page.getByText("Could not load deployment")).toBeVisible();
  await page.getByRole("button", { name: /Stop rig/ }).click();
  await expect(page.getByText(/Waiting for stop/)).toBeVisible();
  expect(calls).toEqual(["stop"]);
});
