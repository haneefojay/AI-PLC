import { describe, expect, it } from "vitest";

import { ApiError } from "./errors";
import { MAX_RETRIES, createQueryClient, retryDelay, shouldRetry } from "./query";

function apiError(status: number | null, retryable: boolean) {
  return new ApiError({ code: "x", message: "m", status, retryable, requestId: null });
}

describe("shouldRetry", () => {
  it("retries retryable errors up to the limit", () => {
    expect(shouldRetry(0, apiError(503, true))).toBe(true);
    expect(shouldRetry(MAX_RETRIES - 1, apiError(null, true))).toBe(true);
    expect(shouldRetry(MAX_RETRIES, apiError(503, true))).toBe(false);
  });

  it("never retries non-retryable errors such as 4xx", () => {
    for (const status of [400, 401, 404, 409, 422]) {
      expect(shouldRetry(0, apiError(status, false))).toBe(false);
    }
  });

  it("does not retry unknown errors (programming bugs)", () => {
    expect(shouldRetry(0, new TypeError("x is undefined"))).toBe(false);
  });
});

describe("retryDelay", () => {
  it("backs off exponentially with a cap", () => {
    expect([0, 1, 2, 3, 10].map(retryDelay)).toEqual([500, 1_000, 2_000, 4_000, 8_000]);
  });
});

describe("createQueryClient", () => {
  it("uses the shared retry policy and never retries mutations", () => {
    const defaults = createQueryClient().getDefaultOptions();
    expect(defaults.queries?.retry).toBe(shouldRetry);
    expect(defaults.mutations?.retry).toBe(false);
  });
});
