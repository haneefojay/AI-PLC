import { expect, test } from "@playwright/test";

for (const cancel of [true, false]) {
  test(`recovery link requires explicit ${cancel ? "cancellation" : "password proof"}`, async ({
    page,
  }) => {
    let posts = 0;
    await page.route("**/api/v1/me", (route) =>
      route.fulfill({ status: 401, json: { error: { code: "unauthorized" } } }),
    );
    await page.route(`**/api/v1/auth/mfa-reset/${cancel ? "cancel" : "confirm"}`, async (route) => {
      posts++;
      expect(route.request().postDataJSON()).toEqual({
        token: "opaque",
        ...(cancel ? {} : { password: "my test password" }),
      });
      await route.fulfill({ status: 204 });
    });
    await page.goto(`/mfa-reset${cancel ? "/cancel" : ""}#token=opaque`);
    const button = page.getByRole("button", {
      name: cancel ? "Cancel recovery" : "Confirm recovery",
    });
    await expect(button).toBeVisible();
    expect(new URL(page.url()).hash).toBe("");
    expect(posts).toBe(0);
    if (!cancel) {
      await expect(button).toBeDisabled();
      await page.getByLabel("Password", { exact: true }).fill("my test password");
    }
    await button.click();
    await expect(
      page.getByRole("heading", { name: cancel ? "Recovery cancelled" : "Recovery scheduled" }),
    ).toBeVisible();
    expect(posts).toBe(1);
  });
}
