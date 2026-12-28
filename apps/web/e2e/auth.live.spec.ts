import { API_URL, expect, PASSWORD, test, tokenFromMail, uniqueEmail } from "./fixtures/auth";

// Roadmap P3, first half, against the real API, worker and Mailpit: sign up in the browser,
// verify from the email, land in a personal organisation, sign out, reset the password, and sign
// in with the new one. One registration per run.
//
//   AIPLC_API_URL=http://localhost:8000 pnpm test:e2e auth.live

test.skip(!API_URL, "AIPLC_API_URL is not set: no API to test against");
test.describe.configure({ mode: "serial", timeout: 90_000 });

const email = uniqueEmail("signup");
const NEW_PASSWORD = "copper float, quiet weir, long dusk";

test("sign up, verify by email, and arrive in a personal organisation", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Display name").fill("Chidi Nwosu");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();

  const token = await tokenFromMail(page.request, email, /Confirm your email/);
  await page.goto(`/verify-email#token=${token}`);
  await expect(page.getByText("Your email address is verified.")).toBeVisible();
  // The token is gone from the address bar once used.
  expect(new URL(page.url()).hash).toBe("");

  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await page.getByRole("button", { name: "Accept terms and privacy notice" }).click();
  await expect(page.getByText("No projects yet", { exact: true })).toBeVisible();
  // The session lives only in the API's HttpOnly cookie: nothing a script can read.
  expect(await page.evaluate(() => document.cookie)).not.toMatch(/zl_/);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toMatch(/token|session/i);
  await expect(
    page.getByRole("button", { name: "Organisation: Chidi Nwosu Personal. Switch organisation" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Account: Chidi Nwosu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/projects");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fprojects|\/sign-in$/);
});

test("reset a forgotten password and sign in with the new one", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();

  const token = await tokenFromMail(page.request, email, /Reset your Zoralogic password/);
  await page.goto(`/reset-password#token=${token}`);
  await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page.getByText("Password changed")).toBeVisible();

  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(/incorrect/i)).toBeVisible();

  await page.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/projects$/);
});
