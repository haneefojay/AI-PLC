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
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: cancel ? "Recovery cancelled" : "Recovery scheduled" }),
    ).toBeVisible();
    expect(posts).toBe(1);
  });
}

for (const width of [1024, 1440]) {
  for (const theme of ["dark", "light"] as const) {
    test(`invitation and recovery forms fit at ${width}px in ${theme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.route("**/api/v1/me", (route) =>
        route.fulfill({ status: 401, json: { error: { code: "unauthorized" } } }),
      );
      for (const [path, label] of [
        ["/sign-up", "Create account"],
        ["/mfa-reset", "Confirm recovery"],
        ["/mfa-reset/cancel", "Cancel recovery"],
      ] as const) {
        await page.goto(path + "#token=opaque");
        const button = page.getByRole("button", { name: label });
        await expect(button).toBeInViewport();
        await expect(page.locator("html")).toHaveClass(
          theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/,
        );
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        expect(new URL(page.url()).hash).toBe("");
        if (path === "/sign-up") {
          await expect(
            page.getByText(/Use the email address on your beta invitation/),
          ).toBeVisible();
        }
      }
    });
  }
}

for (const width of [1024, 1440]) {
  test(`account deletion requires explicit cancellation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let attempts = 0;
    await page.route("**/api/v1/me", (route) =>
      route.fulfill({ status: 401, json: { error: { code: "unauthorized" } } }),
    );
    await page.route("**/api/v1/auth/deletion/cancel", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ token: "opaque" });
      if (attempts++ === 0) await route.fulfill({ status: 204 });
      else
        await route.fulfill({
          status: 400,
          json: {
            error: {
              code: "invalid_token",
              message: "Expired",
              retryable: false,
              request_id: "test",
            },
          },
        });
    });
    for (const result of ["Deletion cancelled", "This link is invalid or has expired."]) {
      await page.goto("/deletion/cancel#token=opaque");
      const keep = page.getByRole("button", { name: "Keep my account" });
      await expect(keep).toBeVisible();
      expect(new URL(page.url()).hash).toBe("");
      await keep.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByText(result, { exact: true })).toBeVisible();
      await page.goto("/sign-in");
    }
    expect(attempts).toBe(2);
  });
}
