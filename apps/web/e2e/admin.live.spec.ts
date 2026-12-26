import {
  API_URL,
  expect,
  test,
  apiPost,
  signInAsStaff,
  signIn,
  totp,
  tokenFromMail,
  uniqueEmail,
  PASSWORD,
} from "./fixtures/auth";

test("customer verifies a beta sign-up and can confirm and cancel staff-led recovery", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  test.skip(
    !API_URL || !process.env.AIPLC_SEED_PASSWORD || !process.env.AIPLC_SEED_ADMINISTRATOR_TOTP,
    "Needs the development staff seed and live API",
  );
  await signInAsStaff(page, "administrator");
  const email = uniqueEmail("beta");
  const reply = await apiPost(page.request, "/v1/admin/beta-invitations", {
    email,
    reason: "Beta onboarding",
  });
  expect(reply.status(), await reply.text()).toBe(204);
  const token = await tokenFromMail(page.request, email, /Join the beta/);
  const customer = await browser.newPage({ baseURL: test.info().project.use.baseURL! });
  try {
    await customer.goto("/sign-up#token=" + token);
    await expect(customer.getByText(/Use the email address on your beta invitation/)).toBeVisible();
    expect(new URL(customer.url()).hash).toBe("");
    await customer.getByLabel("Display name").fill("Bola Adeyemi");
    await customer.getByLabel("Email", { exact: true }).fill(email);
    await customer.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await customer.getByRole("button", { name: "Create account" }).click();
    await expect(customer.getByRole("heading", { name: "Check your email" })).toBeVisible();
    const proof = await tokenFromMail(customer.request, email, /Confirm your email/);
    await customer.goto("/verify-email#token=" + proof);
    await expect(customer.getByRole("heading", { name: "Email verified" })).toBeVisible();
    const invites = await page.request.get("/api/v1/admin/beta-invitations");
    expect(
      (await invites.json()).items.find((i: { email: string }) => i.email === email).used_at,
    ).toBeTruthy();

    await signIn(customer, email, PASSWORD);
    const setup = await apiPost(customer.request, "/v1/auth/mfa/totp/setup");
    expect(setup.status()).toBe(200);
    const confirm = await apiPost(customer.request, "/v1/auth/mfa/totp/confirm", {
      code: totp((await setup.json()).secret),
    });
    expect(confirm.status()).toBe(200);
    const me = await (await customer.request.get("/api/v1/me")).json();
    const reset = await apiPost(page.request, `/v1/admin/users/${me.user.id}/mfa-reset`, {
      reason: "Lost authenticator",
    });
    expect(reset.status()).toBe(204);
    const recovery = await tokenFromMail(customer.request, email, /Confirm two-step recovery/);
    await customer.goto("/mfa-reset#token=" + recovery);
    await customer.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await customer.getByRole("button", { name: "Confirm recovery" }).click();
    await expect(customer.getByRole("heading", { name: "Recovery scheduled" })).toBeVisible();
    const cancel = await tokenFromMail(customer.request, email, /Cancel two-step recovery/);
    await customer.goto("/mfa-reset/cancel#token=" + cancel);
    await customer.getByRole("button", { name: "Cancel recovery" }).click();
    await expect(customer.getByRole("heading", { name: "Recovery cancelled" })).toBeVisible();
    expect((await (await customer.request.get("/api/v1/me")).json()).user.mfa_enabled).toBe(true);
  } finally {
    await customer.close();
  }
});
