import { test, expect } from "@playwright/test";
import { prepare } from "./fixtures/readiness";

test("keyboard onboarding, settings and read-only views on slow connections", async ({ page }) => {
  test.setTimeout(90000);
  await prepare(page, "/projects");
  await page.route("**/api/v1/me", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 450));
    await route.fallback();
  });
  await page.goto("/projects");
  await expect(page.getByText("Skip tour")).toBeVisible({ timeout: 15000 });
  await page.keyboard.press("Tab");
  await expect(page.getByText("Skip to main content")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /2 of 3/ })).toBeFocused();
  await page.getByRole("button", { name: "Skip tour" }).press("Enter");
  await expect(page.getByRole("button", { name: "Replay tour" })).toBeFocused();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Delete my account" }).press("Enter");
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Delete my account" })).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
});
