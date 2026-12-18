import { expect, test, type Page } from "@playwright/test";

import toolchainInfo from "./fixtures/toolchain-info.json";
import { mockSignedIn, mockSignedOut } from "./fixtures/session";

// The security headers (auth.md §12.3, ASVS V3.4.3, V14) and a check that the content security
// policy blocks nothing the app itself needs: any securitypolicyviolation fails the test.

async function watchViolations(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __cspViolations: string[] }).__cspViolations = seen;
    document.addEventListener("securitypolicyviolation", (event) => {
      seen.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  return () =>
    page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations);
}

const path = (pathname: string) => (url: URL) => url.pathname === pathname;

test("the landing and sign-in pages load without policy violations", async ({ page }) => {
  await mockSignedOut(page);
  const violations = await watchViolations(page);
  for (const url of ["/", "/sign-in", "/sign-up"]) {
    const response = await page.goto(url);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(await violations(), url).toEqual([]);
  }
});

test("the projects list loads without policy violations", async ({ page }) => {
  await mockSignedIn(page);
  await page.route(path("/api/v1/projects"), (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  const violations = await watchViolations(page);
  await page.goto("/projects");
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
  expect(await violations()).toEqual([]);
});

test("the playground editor (Monaco and its workers) loads without policy violations", async ({
  page,
}) => {
  await mockSignedIn(page);
  await page.route("**/api/v1/toolchain/info", (route) => route.fulfill({ json: toolchainInfo }));
  const violations = await watchViolations(page);
  await page.goto("/playground");
  await page
    .getByRole("button", { name: /Tank fill with interlocks/ })
    .first()
    .click();
  await expect(page.locator(".monaco-editor .view-lines").first()).toBeVisible();
  // Give the editor's web workers time to start.
  await page.waitForTimeout(1500);
  expect(await violations()).toEqual([]);
});

test("pages and /api responses carry the security headers", async ({ request }) => {
  for (const url of ["/", "/sign-in", "/plants"]) {
    const response = await request.get(url);
    const headers = response.headers();
    expect(headers["content-security-policy"], url).toContain("default-src 'self'");
    expect(headers["content-security-policy"], url).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"], url).toContain("object-src 'none'");
    expect(headers["content-security-policy"], url).not.toContain("unsafe-eval");
    expect(headers["x-content-type-options"], url).toBe("nosniff");
    expect(headers["referrer-policy"], url).toBe("strict-origin-when-cross-origin");
  }
});

// Next.js headers() does not reach proxied /api/* responses: the API sends its own (auth.md
// §12.3). Checked through the rewrite when an API is running (the live job).
test("/api responses carry the API's own headers through the rewrite", async ({ request }) => {
  test.skip(!process.env.AIPLC_API_URL, "AIPLC_API_URL is not set: no API behind /api");
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response.headers()["content-security-policy"]).toBe(
    "default-src 'none'; frame-ancestors 'none'",
  );
  expect(response.headers()["cache-control"]).toBe("no-store");
});
