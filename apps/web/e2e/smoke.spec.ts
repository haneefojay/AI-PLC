import { expect, test } from "@playwright/test";

test("landing renders the product", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/Zoralogic/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("the component workbench does not exist in production", async ({ page }) => {
  const response = await page.goto("/workbench");
  expect(response?.status()).toBe(404);
});
