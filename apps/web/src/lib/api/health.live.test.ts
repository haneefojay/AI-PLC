import { describe, expect, it } from "vitest";

import { createApiClient, unwrap } from "./client";

// Integration test against a running API. Skipped unless AIPLC_API_URL is set, e.g.
//   make api   (in one terminal)
//   AIPLC_API_URL=http://localhost:8000 pnpm --filter @aiplc/web test
const baseUrl = process.env.AIPLC_API_URL;

describe.skipIf(!baseUrl)("live API", () => {
  it("GET /health through the generated client", async () => {
    const health = await unwrap(createApiClient({ baseUrl }).GET("/health"));
    expect(health.status).toBe("ok");
    expect(health.version).toMatch(/\d+\.\d+\.\d+/);
  });

  it("an unknown route returns the error envelope as ApiError", async () => {
    const client = createApiClient({ baseUrl });
    // Not in the contract on purpose: exercises the server's 404 envelope.
    const call = client.GET("/v1/does-not-exist" as "/health");
    const error = await unwrap(call).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "not_found", status: 404, retryable: false });
    expect((error as { requestId: string }).requestId).toMatch(/^[0-9a-f]{32}$/);
  });
});
