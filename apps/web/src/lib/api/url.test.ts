import { describe, expect, it } from "vitest";

import { apiBaseUrl, apiUrl } from "./url";

describe("apiBaseUrl", () => {
  it("is the page's own origin plus /api, which Next.js rewrites to the API", () => {
    expect(apiBaseUrl("http://localhost:3000")).toBe("http://localhost:3000/api");
    expect(apiBaseUrl("https://app.example.com/")).toBe("https://app.example.com/api");
  });

  it("falls back to the bare path without a page origin", () => {
    expect(apiBaseUrl(undefined)).toBe("/api");
  });
});

describe("apiUrl", () => {
  it("joins base and path with exactly one slash", () => {
    expect(apiUrl("/health", "http://x")).toBe("http://x/health");
    expect(apiUrl("health", "http://x/")).toBe("http://x/health");
    expect(apiUrl("/v1/projects", "/api")).toBe("/api/v1/projects");
  });
});
