import { expect, test as base, type APIRequestContext, type Page } from "@playwright/test";

// The auth fixture for live specs (*.live.spec.ts): real accounts on a running API, reached
// through the web app's /api rewrite so the session cookie lands in the page's browser context.
// Needs AIPLC_API_URL (the API), the worker (emails), Mailpit (AIPLC_MAILPIT_URL) and, for the
// seed user, `make seed` with AIPLC_SEED_PASSWORD. Registration is limited to 10 an hour per IP
// (auth.md §9): live specs register as few users as they can and prefer the seed user.

export const API_URL = process.env.AIPLC_API_URL;
export const MAILPIT_URL = (process.env.AIPLC_MAILPIT_URL ?? "http://localhost:8025").replace(
  /\/+$/,
  "",
);
export const SEED_EMAIL = "demo@zoralogic.example";
export const SEED_PASSWORD = process.env.AIPLC_SEED_PASSWORD;
export const PASSWORD = "brass valve, slow tide, amber lamp";

export interface Account {
  email: string;
  password: string;
  name: string;
}

/** A unique, valid address for this run (Mailpit catches every address). */
export function uniqueEmail(label: string): string {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `e2e-${label}-${stamp}@zoralogic.example`;
}

function origin(): string {
  const baseURL = test.info().project.use.baseURL;
  if (!baseURL) throw new Error("baseURL is not set");
  return new URL(baseURL).origin;
}

/** Calls the API through /api with the web app's Origin (state-changing requests need it). */
export async function apiPost(request: APIRequestContext, path: string, data?: unknown) {
  return request.post(`/api${path}`, { data, headers: { Origin: origin() } });
}

interface MailpitMessage {
  ID: string;
  Subject: string;
  Created: string;
}

/**
 * The token in the newest email to `address` whose subject matches, once the worker has sent
 * it. Tokens arrive in the link's fragment (`#token=`).
 */
export async function tokenFromMail(
  request: APIRequestContext,
  address: string,
  subject: RegExp,
): Promise<string> {
  let token = "";
  await expect
    .poll(
      async () => {
        const search = await request.get(`${MAILPIT_URL}/api/v1/search`, {
          params: { query: `to:"${address}"` },
        });
        if (!search.ok()) return "";
        const { messages } = (await search.json()) as { messages: MailpitMessage[] };
        const message = messages.find((m) => subject.test(m.Subject));
        if (!message) return "";
        const body = await request.get(`${MAILPIT_URL}/api/v1/message/${message.ID}`);
        const { Text } = (await body.json()) as { Text: string };
        token = /#token=([A-Za-z0-9_-]+)/.exec(Text)?.[1] ?? "";
        return token;
      },
      { message: `an email to ${address} matching ${subject}`, timeout: 30_000 },
    )
    .not.toBe("");
  return token;
}

/** Register and verify a new account through the API (one registration). */
export async function newVerifiedUser(request: APIRequestContext, label: string) {
  const account: Account = { email: uniqueEmail(label), password: PASSWORD, name: "Bola Adeyemi" };
  const registered = await apiPost(request, "/v1/auth/register", {
    email: account.email,
    password: account.password,
    display_name: account.name,
  });
  expect(registered.status(), await registered.text()).toBe(202);
  const token = await tokenFromMail(request, account.email, /Confirm your email/);
  const verified = await apiPost(request, "/v1/auth/email-verification", { token });
  expect(verified.status(), await verified.text()).toBe(204);
  return account;
}

/** Sign the page's browser context in (no two-step verification on these accounts). */
export async function signIn(page: Page, email: string, password: string) {
  const response = await apiPost(page.request, "/v1/auth/sign-in", { email, password });
  expect(response.status(), await response.text()).toBe(200);
  expect(await response.json()).toEqual({ status: "signed_in" });
}

export async function signInAsSeedUser(page: Page) {
  if (!SEED_PASSWORD) throw new Error("AIPLC_SEED_PASSWORD is not set");
  await signIn(page, SEED_EMAIL, SEED_PASSWORD);
}

export const test = base;
export { expect };
