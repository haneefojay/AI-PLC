import { expect, test } from "@playwright/test";

import { mockSignedOut } from "./fixtures/session";

test("landing renders the product for a signed-out visitor", async ({ page }) => {
  await mockSignedOut(page);
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/Zoralogic/);
  await expect(
    page.getByRole("heading", { level: 1, name: /verified before it runs/ }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Get started" }).first()).toHaveAttribute(
    "href",
    "/sign-up",
  );
  await expect(page.getByRole("link", { name: "Browse the plants" }).first()).toHaveAttribute(
    "href",
    "/plants",
  );
});

test("the landing header and hero line up on narrow screens", async ({ page }) => {
  await mockSignedOut(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const header = await page.getByRole("banner").boundingBox();
  expect(header?.height).toBeLessThanOrEqual(72);
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 768 });
  const plants = page.getByRole("main").getByRole("link", { name: "Browse the plants" }).first();
  const headline = await page.getByRole("heading", { level: 1 }).boundingBox();
  const button = await plants.boundingBox();
  expect(Math.abs((button?.x ?? 0) - (headline?.x ?? -100))).toBeLessThanOrEqual(1);
});

test("the app header shows the API status", async ({ page }) => {
  await mockSignedOut(page);
  await page.goto("/sign-in");
  // The API status indicator renders whether or not an API is running in this environment.
  await expect(page.getByRole("status").filter({ hasText: /^API / })).toBeVisible();
});

test("the component workbench does not exist in production", async ({ page }) => {
  const response = await page.goto("/workbench");
  expect(response?.status()).toBe(404);
});
