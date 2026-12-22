import { expect, test } from "@playwright/test";

import {
  addSessionCookie,
  apiError,
  me,
  mockHealth,
  mockSignedOut,
  USAGE,
} from "./fixtures/session";

// Route guards and the sign-in flow (design spec §12.3, auth.md §12.1) against a mocked API.
// auth.live.spec.ts walks the same flow against the real API.

const path = (pathname: string) => (url: URL) => url.pathname === pathname;

test("a protected route without a session goes to sign-in and keeps the address", async ({
  page,
}) => {
  await mockSignedOut(page);
  await page.goto("/settings/organization");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings%2Forganization$/);
  await expect(page.getByRole("heading", { name: "Sign in to Zoralogic" })).toBeVisible();
});

test("sign-in with a two-step code returns to the page that asked for it", async ({ page }) => {
  let signedIn = false;
  await mockHealth(page);
  await page.route(path("/api/v1/me"), (route) =>
    signedIn
      ? route.fulfill({ json: me({ mfaEnabled: true }) })
      : route.fulfill(apiError(401, "unauthorized", "Sign in to continue.")),
  );
  await page.route(path("/api/v1/auth/sign-in"), (route) =>
    route.fulfill({ json: { status: "mfa_required" } }),
  );
  await page.route(path("/api/v1/auth/sign-in/mfa"), async (route) => {
    expect(route.request().postDataJSON()).toEqual({ code: "123456" });
    await addSessionCookie(page.context());
    signedIn = true;
    await route.fulfill({ json: { status: "signed_in" } });
  });
  await page.route(path("/api/v1/projects"), (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );

  await page.goto("/sign-in?next=%2Fprojects%3Fstatus%3Darchived");
  await page.getByLabel("Email").fill("ada@example.com");
  await page.getByLabel("Password", { exact: true }).fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Two-step verification" })).toBeVisible();
  await page.getByLabel("Authentication code").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();

  await expect(page).toHaveURL(/\/projects\?status=archived$/);
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Account: Ada Okafor" })).toBeVisible();
});

test("a wrong password shows the API's message; a rate limit shows the wait", async ({ page }) => {
  await mockSignedOut(page);
  let attempts = 0;
  await page.route(path("/api/v1/auth/sign-in"), (route) => {
    attempts += 1;
    if (attempts === 1) {
      return route.fulfill(
        apiError(401, "invalid_credentials", "The email address or password is incorrect."),
      );
    }
    const limited = apiError(429, "rate_limited", "Too many attempts. Try again later.");
    return route.fulfill({ ...limited, headers: { "Retry-After": "90" } });
  });

  await page.goto("/sign-in");
  await page.getByLabel("Email").fill("ada@example.com");
  await page.getByLabel("Password", { exact: true }).fill("wrong password here");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("The email address or password is incorrect.")).toBeVisible();

  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Too many attempts. Try again in 2 min.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeDisabled();
});

test("an expired session on a protected page signs out and explains why", async ({ page }) => {
  await addSessionCookie(page.context());
  await mockSignedOut(page);
  let signedOut = false;
  await page.route(path("/api/v1/auth/sign-out"), async (route) => {
    signedOut = true;
    await page.context().clearCookies();
    await route.fulfill({ status: 204 });
  });
  await page.goto("/projects");
  await expect(page).toHaveURL(/\/sign-in\?.*reason=expired/);
  await expect(page.getByText("Your session ended. Sign in again to continue.")).toBeVisible();
  expect(signedOut).toBe(true);
});

test("sign-out clears drafts and cached data but keeps the theme", async ({ page }) => {
  await addSessionCookie(page.context());
  await mockHealth(page);
  await page.route(path("/api/v1/me"), (route) => route.fulfill({ json: me() }));
  await page.route(path("/api/v1/me/usage"), (route) => route.fulfill({ json: USAGE }));
  await page.route(path("/api/v1/projects"), (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route(path("/api/v1/auth/sign-out"), (route) => route.fulfill({ status: 204 }));
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("zoralogic-theme", "light");
    localStorage.setItem("zoralogic-compile-when-paused", "true");
    localStorage.setItem("zoralogic-playground", JSON.stringify({ open: null, scratch: null }));
  });

  await page.goto("/projects");
  await page.getByRole("button", { name: "Account: Ada Okafor" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);

  const keys = await page.evaluate(() => Object.keys(localStorage).sort());
  expect(keys).toEqual(["zoralogic-compile-when-paused", "zoralogic-theme"]);
});
