import { test, expect } from "@playwright/test";
import { audit, prepare, productPages, publicPages } from "./fixtures/readiness";
import { apiError, me, mockSignedIn } from "./fixtures/session";

test.describe("WCAG 2.2 AA", () => {
  for (const path of [...publicPages, ...productPages, "/admin/staff"]) {
    test(path, async ({ page }) => {
      test.setTimeout(90000);
      await prepare(page, path);
      await page.goto(path);
      await expect(page.locator("main:not([aria-busy=true])").first()).toBeVisible({
        timeout: 15000,
      });
      await expect(page.locator("main [aria-busy=true]")).toHaveCount(0, { timeout: 15000 });
      await expect(page.locator("main")).not.toContainText(/Could not load|Application error/);
      for (const [width, dark] of [
        [1440, false],
        [1024, true],
      ] as const) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((on) => document.documentElement.classList.toggle("dark", on), dark);
        await audit(page, path + " " + width);
        expect
          .soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          .toBeTruthy();
      }
    });
  }
});

test("stale policy pair prevents acceptance and preserves data access", async ({ page }) => {
  await mockSignedIn(page);
  await page.route("**/api/v1/me", (r) =>
    r.fulfill({
      json: { ...me(), policy: { ...me().policy, terms_version: "new", accepted_at: null } },
    }),
  );
  await page.goto("/projects");
  await expect(page.getByRole("button", { name: "Reload current policies" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept terms and privacy notice" })).toHaveCount(
    0,
  );
  await page.locator("summary").press("Enter");
  await expect(page.getByRole("button", { name: "Export my data" })).toBeVisible();
  await audit(page, "policy review");
});

test("a policy change during submission refreshes the review without replay", async ({ page }) => {
  await mockSignedIn(page);
  const policy = { ...me().policy, accepted_at: null };
  let submissions = 0;
  await page.route("**/api/v1/me", (route) => route.fulfill({ json: { ...me(), policy } }));
  await page.route("**/api/v1/me/terms", (route) => {
    submissions++;
    expect(route.request().postDataJSON()).toEqual({
      terms_version: policy.terms_version,
      privacy_version: policy.privacy_version,
    });
    policy.privacy_version = "new";
    return route.fulfill(apiError(409, "conflict", "The policies have changed."));
  });
  await page.goto("/settings#privacy");
  await page.getByRole("button", { name: "Accept terms and privacy notice" }).click();
  await expect(page.getByRole("button", { name: "Reload current policies" })).toBeVisible();
  await expect(page).toHaveURL(/settings#privacy$/);
  expect(submissions).toBe(1);
});

test("export asks for proof, retries once and respects the server cooldown", async ({ page }) => {
  await prepare(page, "/settings");
  let attempts = 0;
  await page.route("**/api/v1/me/export", (route) => {
    attempts++;
    return route.fulfill(
      attempts === 1
        ? apiError(403, "reauthentication_required", "Confirm your identity.")
        : { ...apiError(429, "rate_limited", "Wait."), headers: { "Retry-After": "60" } },
    );
  });
  await page.route("**/api/v1/auth/reauthenticate", (route) => route.fulfill({ status: 204 }));
  await page.goto("/settings#privacy");
  const button = page.getByRole("button", { name: "Export my data" });
  await button.click();
  const proof = page.getByRole("dialog");
  await proof.getByLabel("Password", { exact: true }).fill("disposable example");
  await proof.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText(/Too many attempts. Try again/)).toBeVisible();
  await expect(button).toBeDisabled();
  expect(attempts).toBe(2);
});
