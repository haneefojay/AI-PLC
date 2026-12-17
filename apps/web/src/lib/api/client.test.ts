import { describe, expect, it, vi } from "vitest";

import { createApiClient, unwrap } from "./client";
import { ApiError } from "./errors";

const BASE = "http://api.test";

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("generated client: GET /health", () => {
  it("returns typed data and sends a valid X-Request-ID", async () => {
    const fetch = vi.fn(async (_request: Request) => json({ status: "ok", version: "0.1.0" }));
    const client = createApiClient({ baseUrl: BASE, fetch });

    const health = await unwrap(client.GET("/health"));

    expect(health).toEqual({ status: "ok", version: "0.1.0" });
    const request = fetch.mock.calls[0][0];
    expect(request.url).toBe(`${BASE}/health`);
    expect(request.headers.get("X-Request-ID")).toMatch(/^[0-9a-f]{32}$/);
  });

  it("keeps a caller-supplied X-Request-ID", async () => {
    const fetch = vi.fn(async (_request: Request) => json({ status: "ok", version: "0.1.0" }));
    const client = createApiClient({ baseUrl: BASE, fetch });

    await unwrap(client.GET("/health", { headers: { "X-Request-ID": "support-ticket-42" } }));

    expect(fetch.mock.calls[0][0].headers.get("X-Request-ID")).toBe("support-ticket-42");
  });

  it("throws ApiError parsed from the error envelope", async () => {
    const body = {
      error: {
        code: "service_unavailable",
        message: "The API is starting up.",
        retryable: true,
        request_id: "abc12345",
        details: null,
      },
    };
    const client = createApiClient({ baseUrl: BASE, fetch: async () => json(body, 503) });

    const error = await unwrap(client.GET("/health")).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "service_unavailable",
      status: 503,
      retryable: true,
      requestId: "abc12345",
    });
  });

  it("throws a retryable network_error when fetch rejects", async () => {
    const client = createApiClient({
      baseUrl: BASE,
      fetch: async () => {
        throw new TypeError("Failed to fetch");
      },
    });

    const error = await unwrap(client.GET("/health")).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: "network_error", retryable: true, status: null });
  });
});
