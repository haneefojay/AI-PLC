import { createHmac } from "node:crypto";

import {
  expect,
  test as base,
  type APIRequestContext,
  type Cookie,
  type Page,
} from "@playwright/test";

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
  await acceptPolicies(page);
}

let seedSession: Cookie[] | null = null;

/**
 * Signs the page's context in as the seed user. The session is made once per worker and its
 * cookie reused: sign-in is limited to 30 attempts per 10 minutes per IP (auth.md §9). No spec
 * signs the seed user out.
 */
export async function signInAsSeedUser(page: Page) {
  if (!SEED_PASSWORD) throw new Error("AIPLC_SEED_PASSWORD is not set");
  if (seedSession) {
    await page.context().addCookies(seedSession);
    // Switching organisation gives the session a new cookie, so a cached one can be dead.
    if ((await page.request.get("/api/v1/me")).ok()) return;
  }
  await signIn(page, SEED_EMAIL, SEED_PASSWORD);
  seedSession = await page.context().cookies();
}

/** The current 30-second step of a TOTP clock (RFC 6238). */
export function totpStep(now = Date.now()): number {
  return Math.floor(now / 30_000);
}

/** A 6-digit TOTP code (SHA-1, 30 s) for a base32 secret, as an authenticator app shows it. */
export function totp(secret: string, step = totpStep()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/[\s=]/g, "").toUpperCase()) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac("sha1", key).update(counter).digest();
  const offset = hash[hash.length - 1]! & 0x0f;
  const value = (hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return value.toString().padStart(6, "0");
}

export const test = base;
export { expect };

/** Requires the local seed password and the development-only secret printed by make seed. */
export async function signInAsStaff(page: Page, role: "administrator" | "support") {
  const secret = process.env[`AIPLC_SEED_${role.toUpperCase()}_TOTP`];
  if (!SEED_PASSWORD || !secret) throw new Error("Set seed password and staff TOTP secret");
  // A retried test can still be in the time step consumed by its first login.
  if (test.info().retry > 0) {
    const nextStep = (totpStep() + 1) * 30_000;
    await new Promise((resolve) => setTimeout(resolve, nextStep - Date.now()));
  }
  const first = await apiPost(page.request, "/v1/auth/sign-in", {
    email: `${role}@zoralogic.example`,
    password: SEED_PASSWORD,
  });
  expect((await first.json()).status).toBe("mfa_required");
  const second = await apiPost(page.request, "/v1/auth/sign-in/mfa", { code: totp(secret) });
  expect((await second.json()).status).toBe("signed_in");
  await acceptPolicies(page);
  expect((await (await page.request.get("/api/v1/me")).json()).platform_role).toBe(role);
}

async function acceptPolicies(page: Page) {
  const { policy } = await (await page.request.get("/api/v1/me")).json();
  if (!policy.accepted_at)
    expect(
      (
        await apiPost(page.request, "/v1/me/terms", {
          terms_version: policy.terms_version,
          privacy_version: policy.privacy_version,
        })
      ).status(),
    ).toBe(204);
}
