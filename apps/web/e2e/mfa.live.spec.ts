import { API_URL, expect, newVerifiedUser, signIn, test, totp, totpStep } from "./fixtures/auth";

// Two-step verification against the real API (auth.md §7): turn it on from the settings screen
// with a code from the key, keep the recovery codes, then sign in with a recovery code and with
// an authenticator code. One registration per run.

test.skip(!API_URL, "AIPLC_API_URL is not set: no API to test against");
test.setTimeout(120_000);

test("turn on two-step verification and sign in with a recovery code and a TOTP code", async ({
  page,
}) => {
  const account = await newVerifiedUser(page.request, "mfa");
  await signIn(page, account.email, account.password);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Add an authenticator app" }).click();
  const key = page.locator("code").filter({ hasText: /^[A-Z2-7 ]+$/ });
  const secret = (await key.innerText()).replace(/\s/g, "");
  expect(secret.length).toBeGreaterThanOrEqual(16);
  const usedStep = totpStep();
  await page.getByLabel("Code from the app").fill(totp(secret, usedStep));
  await page.getByRole("button", { name: "Turn on" }).click();

  const codes = page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem");
  await expect(codes).toHaveCount(10);
  const recoveryCode = (await codes.first().innerText()).trim();
  await page.getByRole("button", { name: "I have saved these codes" }).click();
  await expect(
    page.getByText("Sign-in asks for a code from your authenticator app."),
  ).toBeVisible();

  const signOut = async () => {
    await page.getByRole("button", { name: `Account: ${account.name}` }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
  };
  const passwordStep = async () => {
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Two-step verification" })).toBeVisible();
  };

  await signOut();
  await passwordStep();
  await page.getByRole("button", { name: "Use a recovery code" }).click();
  await page.getByLabel("Recovery code").fill(recoveryCode);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/projects$/);

  // A TOTP code is accepted once: wait for the authenticator's next code.
  await signOut();
  await expect
    .poll(() => totpStep(), { timeout: 35_000, intervals: [1000] })
    .toBeGreaterThan(usedStep);
  await passwordStep();
  await page.getByLabel("Authentication code").fill(totp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/projects$/);
});
