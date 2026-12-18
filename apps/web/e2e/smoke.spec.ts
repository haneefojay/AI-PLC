import { expect, test } from "@playwright/test";

import { mockSignedOut } from "./fixtures/session";

test("landing renders the product for a signed-out visitor", async ({ page }) => {
  await mockSignedOut(page);
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/Zoralogic/);
  await expect(
    page.getByRole("heading", { level: 1, name: /verified against a simulated plant/ }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  // The API status indicator renders whether or not an API is running in this environment.
  await expect(page.getByRole("status").filter({ hasText: /^API / })).toBeVisible();
});

test("the component workbench does not exist in production", async ({ page }) => {
  const response = await page.goto("/workbench");
  expect(response?.status()).toBe(404);
});
