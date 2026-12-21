import { expect, test } from "@playwright/test";

import { apiError, mockHealth, mockSignedIn, mockSignedOut } from "./fixtures/session";

// The server renders "loading" where the signed-in user goes. However early `GET /v1/me` answers,
// the first render in the browser must match that HTML, or React throws the page away and starts
// again (error 418 in a production build).

const PAGES = {
  "signed in": ["/projects", "/settings", "/plants", "/playground"],
  "signed out": ["/", "/sign-in", "/sign-up", "/plants"],
};

for (const [state, paths] of Object.entries(PAGES)) {
  for (const path of paths) {
    test(`${path} hydrates cleanly, ${state}`, async ({ page }) => {
      // Nothing reaches a real API: its 401 would send the page to sign-in. Later routes win.
      await page.route("**/api/v1/**", (route) =>
        route.fulfill(apiError(404, "not_found", "Not found.")),
      );
      await (state === "signed in" ? mockSignedIn(page) : mockSignedOut(page));
      await mockHealth(page);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      for (let load = 0; load < 3; load += 1) {
        await page.goto(path);
        await expect(
          state === "signed in"
            ? page.getByRole("button", { name: /^Account:/ })
            : page.getByRole("heading", { level: 1 }),
        ).toBeVisible();
      }
      expect(errors.filter((m) => /hydrat|#4(18|23|25)/i.test(m))).toEqual([]);
    });
  }
}
