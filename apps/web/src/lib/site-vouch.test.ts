import type { IncomingMessage } from "node:http";

import { describe, expect, it } from "vitest";

import { PROOF_HEADER, siteSecret, vouch } from "../../site-vouch.mjs";

const SECRET = "s".repeat(32);

function request(url: string, address: string, headers: Record<string, string> = {}) {
  return { url, headers, socket: { remoteAddress: address } } as unknown as IncomingMessage;
}

describe("the web server at the rig", () => {
  it("adds the address it saw, and proves that it did", () => {
    const local = request("/api/v1/targets", "::1");
    vouch(local, SECRET);
    expect(local.headers).toEqual({ "x-forwarded-for": "::1", [PROOF_HEADER]: SECRET });
  });

  it("keeps a forged address visible beside the real one, and drops a forged proof", () => {
    const forged = request("/api/v1/targets", "192.168.1.20", {
      "x-forwarded-for": "127.0.0.1",
      [PROOF_HEADER]: "guess",
    });
    vouch(forged, SECRET);
    expect(forged.headers["x-forwarded-for"]).toBe("127.0.0.1, 192.168.1.20");
    expect(forged.headers[PROOF_HEADER]).toBe(SECRET);
    const page = request("/projects", "127.0.0.1", { [PROOF_HEADER]: "guess" });
    vouch(page, SECRET);
    expect(page.headers).not.toHaveProperty(PROOF_HEADER);
  });

  it("does not start without a real secret", () => {
    expect(siteSecret({ AIPLC_SITE_WEB_SECRET: SECRET }, {})).toBe(SECRET);
    expect(siteSecret({}, { AIPLC_SITE_WEB_SECRET: SECRET })).toBe(SECRET);
    expect(() => siteSecret({}, {})).toThrow("AIPLC_SITE_WEB_SECRET");
    expect(() => siteSecret({ AIPLC_SITE_WEB_SECRET: "short" }, {})).toThrow("32 characters");
  });
});
