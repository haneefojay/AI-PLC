import { describe, expect, it } from "vitest";

import { isProtectedPath, safeNextPath, signInUrl } from "./routes";

describe("safeNextPath", () => {
  it("keeps paths on this origin", () => {
    expect(safeNextPath("/projects/0193")).toBe("/projects/0193");
    expect(safeNextPath("/projects?status=archived&q=tank")).toBe(
      "/projects?status=archived&q=tank",
    );
    expect(safeNextPath("/settings#sessions")).toBe("/settings#sessions");
  });

  it.each([
    "https://evil.example/",
    "//evil.example/projects",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "projects",
    "/%0d%0aSet-Cookie:x",
    "/projects\n",
    "",
  ])("refuses %j", (raw) => {
    const out = safeNextPath(raw);
    expect(out.startsWith("/")).toBe(true);
    expect(out.startsWith("//")).toBe(false);
    if (raw !== "/%0d%0aSet-Cookie:x") expect(out).toBe("/projects");
  });

  it("never sends the user back to sign-in or sign-up", () => {
    expect(safeNextPath("/sign-in?next=/projects")).toBe("/projects");
    expect(safeNextPath("/sign-up")).toBe("/projects");
  });

  it("uses the fallback when missing", () => {
    expect(safeNextPath(null)).toBe("/projects");
    expect(safeNextPath(undefined, "/")).toBe("/");
  });
});

describe("isProtectedPath", () => {
  it("covers the protected sections and everything below them", () => {
    expect(isProtectedPath("/projects")).toBe(true);
    expect(isProtectedPath("/projects/abc")).toBe(true);
    expect(isProtectedPath("/settings/organization")).toBe(true);
    expect(isProtectedPath("/playground")).toBe(true);
    expect(isProtectedPath("/admin")).toBe(true);
    expect(isProtectedPath("/admin/users/example")).toBe(true);
    expect(isProtectedPath("/administrator")).toBe(false);
  });

  it("leaves public pages alone", () => {
    for (const path of ["/", "/plants", "/plants/tank-fill-drain", "/sign-in", "/projectsx"]) {
      expect(isProtectedPath(path)).toBe(false);
    }
  });
});

describe("signInUrl", () => {
  it("carries the page the user was on", () => {
    expect(signInUrl("/projects/abc?x=1")).toBe("/sign-in?next=%2Fprojects%2Fabc%3Fx%3D1");
    expect(signInUrl("/settings", "expired")).toBe("/sign-in?next=%2Fsettings&reason=expired");
  });

  it("leaves out the default destination", () => {
    expect(signInUrl("/projects")).toBe("/sign-in");
  });
});
