import { expect, type Page } from "@playwright/test";
import axe from "axe-core";
import { publication } from "./benchmark";
import { me, mockSignedOut, ORG_ID, USER_ID } from "./session";
import { mockWorkspace, PROJECT } from "./workspace";
import run from "./runs/failed-run.json";
import normal from "./plants/motor-start-stop.normal.trace.json";

export const publicPages = [
  "/",
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/invitations/accept",
  "/deletion/cancel",
  "/mfa-reset",
  "/mfa-reset/cancel",
  "/terms",
  "/privacy",
];
export const productPages = [
  "/projects",
  "/settings",
  "/settings/organization",
  "/plants",
  "/plants/motor-start-stop",
  "/playground",
  "/benchmark",
  "/targets",
  "/deployments",
  `/projects/${PROJECT}`,
  `/projects/${PROJECT}/runs/${run.id}`,
  `/reports/${run.id}`,
];
export async function prepare(page: Page, path: string) {
  if (publicPages.includes(path)) return mockSignedOut(page);
  await mockWorkspace(page, { benchmark: [publication()], ladder: true, timerSince: 1000 });
  const empty = { items: [], next_cursor: null };
  const stub = (url: string, json: unknown) =>
    page.route("**/api/v1/" + url, (r) => r.fulfill({ json }));
  await stub("projects?*", empty);
  await stub("projects", empty);
  await stub("plants/motor-start-stop/reference-trace**", normal);
  await stub("auth/mfa", { totp_enabled: false, recovery_codes_remaining: 0 });
  await stub("auth/sessions", empty);
  await stub("me/terms", [me().policy]);
  await stub("organizations/" + ORG_ID, {
    ...me().memberships[0].organization,
    role: "owner",
    created_at: me().user.created_at,
  });
  await stub("organizations/" + ORG_ID + "/*", empty);
  await stub("targets", empty);
  await stub("deployments**", empty);
  await stub("site", { on_site: false });
  await stub("audit?*", empty);
  if (path === "/admin/staff") {
    const user = me({ mfaEnabled: true });
    const role = "administrator";
    await stub("me", {
      ...user,
      platform_role: role,
      admin_read_expires_at: new Date(Date.now() + 1800000).toISOString(),
    });
    await stub("admin/staff", [
      { user_id: USER_ID, role, email: user.user.email, granted_at: user.user.created_at },
    ]);
  }
}

export async function audit(page: Page, path: string) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    // A theme switch transitions foregrounds and backgrounds independently.
    // Measure the settled colours, without waiting on looping loading animations.
    const transitions = document.getAnimations().filter((a) => a instanceof CSSTransition);
    await Promise.allSettled(transitions.map((transition) => transition.finished));
  });
  const issues = await page.evaluate(async (source) => {
    const script = document.createElement("script");
    script.textContent = source;
    document.head.append(script);
    const result = await (window as unknown as { axe: typeof axe }).axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return result.violations.map((v) => ({
      rule: v.id,
      nodes: v.nodes.slice(0, 5).map((n) => [n.target, n.failureSummary]),
    }));
  }, axe.source);
  expect.soft(issues, path).toEqual([]);
}
