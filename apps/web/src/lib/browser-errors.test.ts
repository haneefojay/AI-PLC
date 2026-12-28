import { afterEach, expect, it, vi } from "vitest";
import { reportBrowserFailure, sentryEndpoint } from "./browser-errors";

afterEach(() => vi.unstubAllGlobals());
it("keeps telemetry off without an HTTPS public DSN", () => {
  for (const input of [
    undefined,
    "",
    "broken",
    "http://abc@invalid.example/1",
    "https://abc:secret@invalid.example/1",
  ])
    expect(sentryEndpoint(input)).toBeNull();
});
it("sends only a fixed operation and error class", () => {
  const send = vi.fn().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", send);
  const endpoint = sentryEndpoint("https://abc@invalid.example/123")!;
  const error = new TypeError("operator name and PLC program");
  error.name = "secret";
  reportBrowserFailure(endpoint, "window.error", error);
  const [url, init] = send.mock.calls[0];
  expect(url.pathname).toBe("/api/123/envelope/");
  expect(init).toMatchObject({
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
  });
  expect(init.body).not.toMatch(/operator|PLC|secret|stack/);
  expect(JSON.parse(init.body.split("\n")[2])).toMatchObject({
    message: "window.error",
    tags: { error_type: "TypeError" },
  });
});
