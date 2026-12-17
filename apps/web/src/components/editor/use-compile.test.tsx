import type { CompileResult } from "@aiplc/ts-contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

import clean from "../../../e2e/fixtures/compile/clean.json";
import mixed from "../../../e2e/fixtures/compile/mixed.json";
import { AUTO_COMPILE_STORAGE_KEY, COMPILE_PAUSE_MS, useCompile } from "./use-compile";

const compileSource = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/toolchain", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/toolchain")>()),
  compileSource,
}));

const CLEAN = clean.response as CompileResult;
const MIXED = mixed.response as CompileResult;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function setup(initial: string, enabled = true) {
  return renderHook(({ source }) => useCompile({ source, enabled }), {
    initialProps: { source: initial },
    wrapper,
  });
}

/** Let resolved promises run, then advance fake time. */
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setOnline(online: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  window.dispatchEvent(new Event(online ? "online" : "offline"));
}

beforeEach(() => {
  vi.useFakeTimers();
  compileSource.mockReset();
  localStorage.clear();
  setOnline(true);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useCompile", () => {
  it("does not compile on load", async () => {
    const { result } = setup(clean.source);
    await advance(COMPILE_PAUSE_MS * 2);
    expect(compileSource).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ outcome: null, edited: false, compiling: false });
  });

  it("compiles 1.5 s after the last edit, not before", async () => {
    compileSource.mockResolvedValue(MIXED);
    const { result, rerender } = setup(clean.source);
    rerender({ source: mixed.source });
    await advance(COMPILE_PAUSE_MS - 100);
    rerender({ source: `${mixed.source}` });
    expect(compileSource).not.toHaveBeenCalled();
    await advance(100);
    expect(compileSource).toHaveBeenCalledTimes(1);
    expect(compileSource.mock.calls[0][0]).toBe(mixed.source);
    expect(result.current.outcome?.result).toEqual(MIXED);
    expect(result.current.stale).toBe(false);
    expect(result.current.edited).toBe(false);
  });

  it("does not compile while typing continues", async () => {
    compileSource.mockResolvedValue(CLEAN);
    const { rerender } = setup("");
    for (const text of ["P", "PR", "PRO", "PROG"]) {
      rerender({ source: text });
      await advance(1000);
    }
    expect(compileSource).not.toHaveBeenCalled();
    await advance(500);
    expect(compileSource).toHaveBeenCalledTimes(1);
    expect(compileSource.mock.calls[0][0]).toBe("PROG");
  });

  it("compiles on demand and keeps one request in flight", async () => {
    const first = deferred<CompileResult>();
    compileSource.mockReturnValueOnce(first.promise);
    const { result } = setup(clean.source);
    await act(async () => {
      result.current.compile();
      result.current.compile();
    });
    expect(compileSource).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ compiling: true, canCompile: false });
    await act(async () => first.resolve(CLEAN));
    expect(result.current).toMatchObject({ compiling: false, stale: false });
    expect(result.current.outcome?.result.ok).toBe(true);
    // The queued request had nothing new to compile.
    expect(compileSource).toHaveBeenCalledTimes(1);
  });

  it("ignores a result for text that changed while compiling (latest result wins)", async () => {
    const first = deferred<CompileResult>();
    compileSource.mockReturnValueOnce(first.promise).mockResolvedValueOnce(CLEAN);
    const { result, rerender } = setup(mixed.source);
    act(() => result.current.compile());
    rerender({ source: clean.source });
    await act(async () => first.resolve(MIXED));
    expect(result.current.outcome).toBeNull();
    // Compile when I pause picks up the new text.
    await advance(COMPILE_PAUSE_MS);
    expect(compileSource).toHaveBeenCalledTimes(2);
    expect(compileSource.mock.calls[1][0]).toBe(clean.source);
    expect(result.current.outcome?.result).toEqual(CLEAN);
  });

  it("marks the previous result stale while the text differs", async () => {
    compileSource.mockResolvedValue(MIXED);
    const { result, rerender } = setup(mixed.source);
    await act(async () => result.current.compile());
    rerender({ source: `${mixed.source}\n` });
    expect(result.current).toMatchObject({ stale: true, edited: true });
    expect(result.current.outcome?.result).toEqual(MIXED);
  });

  it("pauses on a 429 for Retry-After seconds, then resumes", async () => {
    compileSource.mockRejectedValueOnce(
      new ApiError({
        code: "rate_limited",
        message: "Too many compile requests. Try again shortly.",
        status: 429,
        retryable: true,
        requestId: "r1",
        retryAfterSeconds: 24,
      }),
    );
    compileSource.mockResolvedValue(CLEAN);
    const { result, rerender } = setup(clean.source);
    await act(async () => result.current.compile());
    expect(result.current.failure?.error.code).toBe("rate_limited");
    expect(result.current).toMatchObject({ autoPaused: "rate_limited", canCompile: false });
    expect(result.current.rateLimitSecondsLeft).toBe(24);

    rerender({ source: `${clean.source} ` });
    await advance(COMPILE_PAUSE_MS);
    act(() => result.current.compile());
    expect(compileSource).toHaveBeenCalledTimes(1);

    await advance(10_000);
    expect(result.current.rateLimitSecondsLeft).toBeLessThanOrEqual(14);
    await advance(14_000);
    expect(result.current.autoPaused).toBeNull();
    await advance(COMPILE_PAUSE_MS);
    expect(compileSource).toHaveBeenCalledTimes(2);
    expect(result.current.failure).toBeNull();
  });

  it("keeps a service error until the next result", async () => {
    const unavailable = new ApiError({
      code: "service_unavailable",
      message: "The compiler is not available right now.",
      status: 503,
      retryable: true,
      requestId: "r2",
    });
    compileSource.mockRejectedValueOnce(unavailable).mockResolvedValueOnce(CLEAN);
    const { result } = setup(clean.source);
    await act(async () => result.current.compile());
    expect(result.current.failure?.error).toBe(unavailable);
    await act(async () => result.current.compile());
    expect(result.current.failure).toBeNull();
    expect(result.current.outcome?.result).toEqual(CLEAN);
  });

  it("does not compile while offline", async () => {
    compileSource.mockResolvedValue(CLEAN);
    const { result, rerender } = setup(clean.source);
    act(() => setOnline(false));
    rerender({ source: `${clean.source}\n` });
    await advance(COMPILE_PAUSE_MS * 2);
    act(() => result.current.compile());
    expect(compileSource).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({
      online: false,
      autoPaused: "offline",
      canCompile: false,
    });
    act(() => setOnline(true));
    await advance(COMPILE_PAUSE_MS);
    expect(compileSource).toHaveBeenCalledTimes(1);
  });

  it("respects 'Compile when I pause' being off, and remembers it", async () => {
    compileSource.mockResolvedValue(CLEAN);
    const { result, rerender } = setup(clean.source);
    act(() => result.current.setAutoCompile(false));
    expect(localStorage.getItem(AUTO_COMPILE_STORAGE_KEY)).toBe("false");
    rerender({ source: `${clean.source}\n` });
    await advance(COMPILE_PAUSE_MS * 2);
    expect(compileSource).not.toHaveBeenCalled();
  });

  it("does not auto-compile a program over 64 KiB", async () => {
    const { result, rerender } = setup(clean.source);
    rerender({ source: `(* ${"x".repeat(66_000)} *)` });
    await advance(COMPILE_PAUSE_MS * 2);
    expect(compileSource).not.toHaveBeenCalled();
    expect(result.current.autoPaused).toBe("too_large");
  });

  it("compiles nothing for a read-only document", async () => {
    const { result, rerender } = setup(clean.source, false);
    rerender({ source: mixed.source });
    await advance(COMPILE_PAUSE_MS * 2);
    act(() => result.current.compile());
    expect(compileSource).not.toHaveBeenCalled();
    expect(result.current.canCompile).toBe(false);
  });
});

describe("useCompile document switch", () => {
  it("starts the new document from 'not compiled' and drops the old compile", async () => {
    const first = deferred<CompileResult>();
    compileSource.mockReturnValueOnce(first.promise);
    const { result, rerender } = renderHook(
      ({ source, documentKey }) => useCompile({ source, documentKey }),
      { initialProps: { source: mixed.source, documentKey: "scratch" }, wrapper },
    );
    await act(async () => result.current.compile());
    expect(result.current.compiling).toBe(true);
    rerender({ source: clean.source, documentKey: "example/tank_fill" });
    expect(result.current).toMatchObject({ outcome: null, compiling: false, edited: false });
    await act(async () => first.resolve(MIXED));
    expect(result.current.outcome).toBeNull();
    await advance(COMPILE_PAUSE_MS * 2);
    expect(compileSource).toHaveBeenCalledTimes(1);
  });
});
