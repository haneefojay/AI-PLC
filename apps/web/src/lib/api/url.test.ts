import { describe, expect, it } from "vitest";

import { apiBaseUrl, apiUrl } from "./api";

describe("apiBaseUrl", () => {
  it("falls back to the local API when unset or blank", () => {
    expect(apiBaseUrl(undefined)).toBe("http://localhost:8000");
    expect(apiBaseUrl("  ")).toBe("http://localhost:8000");
  });

  it("strips trailing slashes", () => {
    expect(apiBaseUrl("https://api.example.com//")).toBe("https://api.example.com");
  });
});

describe("apiUrl", () => {
  it("joins base and path with exactly one slash", () => {
    expect(apiUrl("/health", "http://x")).toBe("http://x/health");
    expect(apiUrl("health", "http://x")).toBe("http://x/health");
  });
});
