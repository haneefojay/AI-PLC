import { describe, expect, it } from "vitest";

import { ApiError, isApiError, isErrorResponse } from "./errors";

const REQUEST_ID = "0b9c2e5f8a3d4e7f9a1b2c3d4e5f6a7b";

function envelope(code: string, retryable: boolean, details: unknown = null) {
  return {
    error: { code, message: "Project not found.", retryable, request_id: REQUEST_ID, details },
  };
}

function response(status: number, headers: Record<string, string> = {}) {
  return new Response(null, { status, headers });
}

describe("isErrorResponse", () => {
  it("accepts the canonical envelope with or without details", () => {
    expect(isErrorResponse(envelope("not_found", false))).toBe(true);
    const { details: _omit, ...withoutDetails } = envelope("not_found", false).error;
    expect(isErrorResponse({ error: withoutDetails })).toBe(true);
  });

  it.each([
    ["null", null],
    ["a string", "Internal Server Error"],
    ["FastAPI's default shape", { detail: "Not Found" }],
    ["missing retryable", { error: { code: "x", message: "m", request_id: "r" } }],
    ["details not a list", envelope("validation_error", false, { field: "name" })],
  ])("rejects %s", (_label, body) => {
    expect(isErrorResponse(body)).toBe(false);
  });
});

describe("ApiError.fromResponse", () => {
  it.each([
    [400, "bad_request", false],
    [401, "unauthorized", false],
    [403, "forbidden", false],
    [404, "not_found", false],
    [405, "method_not_allowed", false],
    [409, "conflict", false],
    [413, "payload_too_large", false],
    [422, "validation_error", false],
    [429, "rate_limited", true],
    [500, "internal_error", true],
    [503, "service_unavailable", true],
  ])("parses HTTP %i %s from the envelope", (status, code, retryable) => {
    const error = ApiError.fromResponse(response(status), envelope(code, retryable));
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status, code, retryable, requestId: REQUEST_ID });
    expect(error.message).toBe("Project not found.");
  });

  it("keeps validation details", () => {
    const details = [{ location: ["body", "name"], message: "Field required", type: "missing" }];
    const error = ApiError.fromResponse(
      response(422),
      envelope("validation_error", false, details),
    );
    expect(error.details).toEqual(details);
  });

  it("keeps codes added to the API after this client was built", () => {
    const error = ApiError.fromResponse(response(418), envelope("quota_exhausted", false));
    expect(error.code).toBe("quota_exhausted");
  });

  it("falls back for a non-envelope 5xx, keeping the header request id", () => {
    const error = ApiError.fromResponse(response(502, { "X-Request-ID": "proxy-abc123" }), null);
    expect(error).toMatchObject({
      code: "invalid_response",
      status: 502,
      retryable: true,
      requestId: "proxy-abc123",
    });
  });

  it("falls back for a non-envelope 4xx as not retryable", () => {
    const error = ApiError.fromResponse(response(404), { detail: "Not Found" });
    expect(error).toMatchObject({ code: "invalid_response", retryable: false, requestId: null });
  });
});

describe("ApiError.fromNetworkError", () => {
  it("is retryable, has no status and keeps the cause", () => {
    const cause = new TypeError("Failed to fetch");
    const error = ApiError.fromNetworkError(cause);
    expect(error).toMatchObject({ code: "network_error", status: null, retryable: true });
    expect(error.cause).toBe(cause);
    expect(isApiError(error)).toBe(true);
    expect(isApiError(cause)).toBe(false);
  });
});
