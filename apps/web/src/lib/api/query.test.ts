import { describe, expect, it, vi } from "vitest";

import { ApiError } from "./errors";
import { MAX_RETRIES, createQueryClient, isUnauthorized, retryDelay, shouldRetry } from "./query";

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

describe("the 401 handler", () => {
  const unauthorized = new ApiError({
    code: "unauthorized",
    message: "Sign in to continue.",
    status: 401,
    retryable: false,
    requestId: null,
  });

  it("recognises only 401 unauthorized (not invalid_credentials)", () => {
    expect(isUnauthorized(unauthorized)).toBe(true);
    const wrongPassword = new ApiError({
      code: "invalid_credentials",
      message: "Email or password is incorrect.",
      status: 401,
      retryable: false,
      requestId: null,
    });
    expect(isUnauthorized(wrongPassword)).toBe(false);
    expect(isUnauthorized(new Error("x"))).toBe(false);
  });

  it("is called when a query or a mutation fails with 401 unauthorized", async () => {
    const onUnauthorized = vi.fn();
    const client = createQueryClient({ onUnauthorized });
    await client
      .fetchQuery({ queryKey: ["x"], queryFn: () => Promise.reject(unauthorized) })
      .catch(() => {});
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    await client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.reject(unauthorized) })
      .execute(undefined)
      .catch(() => {});
    expect(onUnauthorized).toHaveBeenCalledTimes(2);
  });

  it("is not called for other errors", async () => {
    const onUnauthorized = vi.fn();
    const client = createQueryClient({ onUnauthorized });
    await client
      .fetchQuery({ queryKey: ["y"], queryFn: () => Promise.reject(apiError(404, false)) })
      .catch(() => {});
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
