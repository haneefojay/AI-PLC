import type { BrowserContext, Page, Route } from "@playwright/test";

// A mocked session for the e2e job, which runs without an API. The proxy (src/proxy.ts) only
// checks that a session cookie exists; `GET /v1/me` decides who is signed in. Live specs use
// fixtures/auth.ts against the real API instead.

export const ORG_ID = "6c1b8f7e-1d1a-4c55-9a51-2f7e7c1a0a01";
export const TEAM_ID = "6c1b8f7e-1d1a-4c55-9a51-2f7e7c1a0a02";
export const USER_ID = "0d8f3a52-6f0e-4f7a-b3c4-5a1d2e3f4a01";

export interface MeOptions {
  emailVerified?: boolean;
  mfaEnabled?: boolean;
}

export function me({ emailVerified = true, mfaEnabled = false }: MeOptions = {}) {
  return {
    user: {
      id: USER_ID,
      email: "ada@example.com",
      display_name: "Ada Okafor",
      email_verified: emailVerified,
      mfa_enabled: mfaEnabled,
      created_at: "2026-12-01T09:00:00Z",
    },
    active_organization_id: ORG_ID,
    memberships: [
      { organization: { id: ORG_ID, name: "Ada Okafor", personal: true }, role: "owner" },
      { organization: { id: TEAM_ID, name: "Demo Water Works", personal: false }, role: "admin" },
    ],
    policy: {
      terms_version: "2026-12-27",
      privacy_version: "2026-12-27",
      accepted_at: "2026-12-27T12:00:00Z",
    },
    recent_auth_expires_at: null,
    recent_mfa_expires_at: null,
    platform_role: null,
    admin_read_expires_at: null,
    admin_write_expires_at: null,
  };
}

export function apiError(status: number, code: string, message: string, details: unknown = null) {
  return {
    status,
    json: {
      error: { code, message, retryable: status >= 500, request_id: "e2e-request", details },
    },
  };
}

/** The API's health check, so the header's status indicator settles. */
export async function mockHealth(page: Page) {
  await page.route("**/api/health", (route) =>
    route.fulfill({ json: { status: "ok", version: "0.1.0" } }),
  );
}

/** Signed out: `/v1/me` answers 401 and there is no session cookie. */
export async function mockSignedOut(page: Page) {
  await mockHealth(page);
  await page.route("**/api/v1/me", (route) =>
    route.fulfill(apiError(401, "unauthorized", "Sign in to continue.")),
  );
}

/** `GET /v1/me/usage`, read by the header on every signed-in page. */
export const USAGE = {
  runs: {
    day: "2026-12-21",
    used_today: 3,
    daily_limit: 50,
    remaining_today: 47,
    active: 0,
    concurrent_limit: 1,
    long_active: 0,
    long_concurrent_limit: 1,
    resets_at: "2026-12-22T00:00:00Z",
  },
  ai: { used_usd: 0.4, limit_usd: 10, remaining_usd: 9.6 },
};

/** Signed in: a session cookie for the proxy and a `/v1/me` answer for the app. */
export async function mockSignedIn(page: Page, options: MeOptions = {}) {
  await addSessionCookie(page.context());
  await mockHealth(page);
  await page.route("**/api/v1/me", (route: Route) => route.fulfill({ json: me(options) }));
  await page.route("**/api/v1/me/usage", (route) => route.fulfill({ json: USAGE }));
}

export async function addSessionCookie(context: BrowserContext) {
  await context.addCookies([
    { name: "zl_session", value: "e2e", domain: "localhost", path: "/", httpOnly: true },
  ]);
}
