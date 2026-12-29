import { test, expect, type Page } from "@playwright/test";
import { mockSignedIn, me, apiError, USER_ID, ORG_ID } from "./fixtures/session";

async function staff(page: Page, role = "administrator") {
  await mockSignedIn(page);
  const session = {
    ...me({ mfaEnabled: true }),
    platform_role: role,
    admin_read_expires_at: new Date(Date.now() + 1800000).toISOString(),
    admin_write_expires_at: null as string | null,
  };
  await page.route("**/api/v1/me", (r) => r.fulfill({ json: session }));
  await page.route("**/api/v1/admin/staff", (r) =>
    r.fulfill({
      json: [
        { user_id: USER_ID, role, email: session.user.email, granted_at: session.user.created_at },
      ],
    }),
  );
  return session;
}
test("read verification accepts recovery, writes require TOTP and repeat once", async ({
  page,
}) => {
  const session = await staff(page);
  let read = false;
  const codes: string[] = [],
    writes: unknown[] = [];
  await page.route("**/api/v1/admin/switches", (r) =>
    read
      ? r.fulfill({ json: { ai_paused: false, runs_paused: writes.length === 2 } })
      : r.fulfill(apiError(403, "mfa_required", "Verify again.")),
  );
  await page.route("**/api/v1/admin/registration", (r) => r.fulfill({ json: { mode: "open" } }));
  await page.route("**/api/v1/admin/switches/runs", (r) => {
    writes.push(r.request().postDataJSON());
    return session.admin_write_expires_at
      ? r.fulfill({ status: 204 })
      : r.fulfill(apiError(403, "totp_required", "Authenticator required."));
  });
  await page.route("**/api/v1/auth/reauthenticate", (r) => {
    const { code } = r.request().postDataJSON();
    codes.push(code);
    if (code === "123456")
      session.admin_write_expires_at = new Date(Date.now() + 600000).toISOString();
    read = true;
    return r.fulfill({ status: 204 });
  });
  await page.goto("/admin/platform");
  const d = page.getByRole("dialog");
  await d.getByText("Use a recovery code").click();
  await d.getByLabel("Recovery code").fill("fixture-recovery");
  await d.getByRole("button", { name: "Verify" }).click();
  await page.getByRole("button", { name: "Pause runs" }).click();
  await d.getByLabel(/Reason/).fill("Planned maintenance");
  await d.getByLabel(/Type/).fill("pause runs");
  await d.getByRole("button", { name: "Pause runs" }).click();
  await expect(d.getByText("Use a recovery code")).toHaveCount(0);
  await d.getByLabel("Authenticator code").fill("123456");
  await d.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByRole("button", { name: "Resume runs" })).toBeVisible();
  expect(codes).toEqual(["fixture-recovery", "123456"]);
  expect(writes).toEqual(
    Array(2).fill({ reason: "Planned maintenance", confirmation: "pause runs", paused: true }),
  );
});
test("customer deep links hide the console and make no staff requests", async ({ page }) => {
  await mockSignedIn(page);
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/v1/admin/")) requests.push(r.url());
  });
  for (const path of ["/admin/users/" + USER_ID, "/admin/beta", "/admin/unknown"]) {
    await page.goto(path);
    await expect(page.getByText("404", { exact: true })).toBeVisible();
    await expect(page.getByText(/Admin console/)).toHaveCount(0);
  }
  expect(requests).toEqual([]);
});
test("a staff account has no account controls, support cannot see registration or invitations", async ({
  page,
}) => {
  const session = await staff(page, "support");
  await page.route("**/api/v1/admin/users/*", (r) =>
    r.fulfill({
      json: {
        ...session.user,
        email_verified_at: session.user.created_at,
        memberships: [],
        session_count: 1,
        sessions: [],
        overrides: {},
        recent_audit: [],
        month_usd: 0,
      },
    }),
  );
  await page.goto("/admin/users/" + USER_ID);
  await expect(page.getByRole("heading", { name: session.user.display_name })).toBeVisible();
  await expect(page.locator("main button")).toHaveCount(0);
  await page.goto("/admin/beta");
  await expect(page.locator("main")).toContainText("Access denied");
  await expect(page.getByRole("link", { name: "Beta invitations" })).toHaveCount(0);
});
test("a cancellation conflict keeps the final server verdict and never renders customer content", async ({
  page,
}) => {
  await staff(page);
  const run = {
    id: "motor-run",
    organization_id: ORG_ID,
    mode: "manual",
    status: "queued",
    failing_assertions: [],
    cost_usd: 0,
    source: "DO NOT RENDER",
    trace: "DO NOT RENDER",
    prompt: "DO NOT RENDER",
  };
  await page.route("**/api/v1/admin/runs", (r) =>
    r.fulfill({ json: { items: [run], next_cursor: null } }),
  );
  await page.route("**/api/v1/admin/runs/motor-run", (r) => r.fulfill({ json: run }));
  const cancellations: unknown[] = [];
  await page.route("**/api/v1/admin/runs/motor-run/cancel", (r) => {
    cancellations.push(r.request().postDataJSON());
    run.status = "passed";
    return r.fulfill(apiError(409, "conflict", "Already finished."));
  });
  await page.goto("/admin/runs");
  const runOpener = page.getByRole("button", { name: "motor-run" });
  await runOpener.press("Enter");
  const metadata = page.getByRole("dialog", { name: "Run metadata" });
  const cancelRun = metadata.getByRole("button", { name: "Cancel run" });
  await cancelRun.press("Enter");
  const confirm = page.getByRole("dialog", { name: "Cancel run" });
  await expect(confirm.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(cancelRun).toBeFocused();
  await expect(confirm).toHaveCount(0);
  await expect(metadata).toBeVisible();
  expect(cancellations).toEqual([]);
  await page.keyboard.press("Enter");
  await confirm.getByLabel(/Reason/).fill("Test cancellation");
  await confirm.getByRole("button", { name: "Cancel run" }).press("Enter");
  await expect(metadata).toContainText("passed");
  expect(cancellations).toEqual([{ reason: "Test cancellation" }]);
  await expect(page.getByText("Cancel run")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("DO NOT RENDER");
  await page.keyboard.press("Escape");
  await expect(metadata).toHaveCount(0);
  await expect(runOpener).toBeFocused();
});

test("all staff actions open from the keyboard, focus Cancel, and restore focus on Escape", async ({
  page,
}) => {
  test.setTimeout(120000);
  await staff(page);
  const customer = {
    id: "bola",
    display_name: "Bola Adeyemi",
    email: "bola@example.com",
    created_at: "2026-12-01T00:00:00Z",
    mfa_enabled: true,
    session_count: 1,
    sessions: [],
    recent_audit: [],
    memberships: [],
    overrides: {},
    month_usd: 0,
  };
  const team = {
    id: ORG_ID,
    name: "Demo Water Works",
    members: [],
    runs: {},
    deployments: {},
    month_usd: 0,
    overrides: {},
  };
  const paths: Record<string, unknown> = {
    "users/bola": customer,
    "users/recovery": { ...customer, id: "recovery", recovery_pending: true },
    "users/suspended": { ...customer, id: "suspended", suspended_at: customer.created_at },
    "organizations/team": team,
    "organizations/suspended": { ...team, suspended_at: customer.created_at },
    usage: { budget: { monthly_usd: 100, month_usd: 10, today_usd: 1 }, items: [] },
    "beta-invitations": {
      items: [{ id: "invite", email: customer.email, expires_at: "2099-01-01T00:00:00Z" }],
    },
    registration: { mode: "invitation" },
    switches: { ai_paused: false, runs_paused: false },
  };
  const writes: string[] = [];
  await page.route("**/api/v1/admin/**", (route) => {
    const path = route.request().url().split("/admin/")[1];
    if (route.request().method() !== "GET") writes.push(path);
    if (path === "staff") return route.fallback();
    return route.fulfill({ json: paths[path] });
  });
  async function review(path: string, names: string[]) {
    await page.goto("/admin/" + path);
    for (const name of names) {
      const button = page.getByRole("button", { name, exact: true });
      await button.press("Enter");
      const dialog = page.getByRole("dialog", { name, exact: true });
      await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("button", { name, exact: true })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(dialog.locator(":focus")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(button).toBeFocused();
    }
  }
  const limits = ["Edit daily runs", "Edit concurrent runs", "Edit concurrent long runs"];
  await review("users/bola", [
    "Schedule deletion",
    "Suspend user",
    "End sessions",
    "Resend verification",
    "Send password reset",
    "Start MFA reset",
    ...limits,
  ]);
  await review("users/recovery", ["Cancel MFA reset"]);
  await review("users/suspended", ["Reactivate user"]);
  await review("organizations/team", ["Suspend organisation", ...limits]);
  await review("organizations/suspended", ["Reactivate organisation"]);
  await review("platform", ["Pause AI", "Pause runs", "Change mode", "Revoke all sessions"]);
  paths.switches = { ai_paused: true, runs_paused: true };
  await review("platform", ["Resume AI", "Resume runs"]);
  await review("usage", ["Set budget"]);
  await review("beta", ["Invite to beta", "Revoke invitation"]);
  expect(writes).toEqual([]);
});
