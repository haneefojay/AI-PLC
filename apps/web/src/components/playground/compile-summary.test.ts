import type { CompileResult } from "@aiplc/ts-contracts";
import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/api/errors";

import clean from "../../../e2e/fixtures/compile/clean.json";
import mixed from "../../../e2e/fixtures/compile/mixed.json";
import warning from "../../../e2e/fixtures/compile/warning.json";
import { statusBarCompile, toolbarBadge, type SummaryInput } from "./compile-summary";

const FINISHED = new Date(2026, 11, 17, 10, 14, 7).getTime();

function outcome(result: unknown) {
  return { result: result as CompileResult, source: "x", finishedAt: FINISHED };
}

function failure(code: string, status: number | null) {
  return {
    error: new ApiError({
      code,
      message: code,
      status,
      retryable: true,
      requestId: null,
    }),
    source: "x",
    at: FINISHED,
  };
}

const BASE: SummaryInput = {
  outcome: null,
  failure: null,
  compiling: false,
  elapsedMs: 0,
  stale: false,
  edited: false,
  online: true,
  rateLimitSecondsLeft: 0,
  autoCompile: true,
  readOnly: false,
  compilerLabel: "strucpp 1.0.0",
};

describe("toolbarBadge (design spec §6 table)", () => {
  it.each<[string, Partial<SummaryInput>, ReturnType<typeof toolbarBadge>]>([
    ["read-only example", { readOnly: true }, null],
    ["idle", {}, { tone: "neutral", label: "Not compiled" }],
    [
      "typing before any result",
      { edited: true },
      { tone: "neutral", label: "Edited · compiles when you pause" },
    ],
    [
      "typing after a result",
      { outcome: outcome(clean.response), stale: true, edited: true },
      { tone: "neutral", label: "Edited · compiles when you pause" },
    ],
    [
      "typing with auto compile off",
      { outcome: outcome(clean.response), stale: true, autoCompile: false },
      { tone: "neutral", label: "Edited · not compiled" },
    ],
    [
      "compiling",
      { compiling: true, elapsedMs: 1200 },
      { tone: "neutral", label: "Compiling · 1.2 s", busy: true },
    ],
    [
      "clean",
      { outcome: outcome(clean.response) },
      { tone: "success", label: "Compiled · 0 problems" },
    ],
    [
      "errors",
      { outcome: outcome(mixed.response) },
      { tone: "danger", label: "1 error · 1 warning" },
    ],
    [
      "warnings",
      { outcome: outcome(warning.response) },
      { tone: "warning", label: "Compiled · 1 warning" },
    ],
    [
      "rate limited",
      { rateLimitSecondsLeft: 24 },
      { tone: "warning", label: "Compile limit · 24 s" },
    ],
    [
      "503",
      { failure: failure("service_unavailable", 503) },
      { tone: "danger", label: "Compiler unavailable" },
    ],
    [
      "504",
      { failure: failure("timeout", 504) },
      { tone: "danger", label: "Timed out after 10 s" },
    ],
    [
      "413",
      { failure: failure("payload_too_large", 413) },
      { tone: "danger", label: "Over 64 KiB" },
    ],
    [
      "offline",
      { online: false, outcome: outcome(mixed.response) },
      { tone: "danger", label: "Offline" },
    ],
  ])("%s", (_, input, expected) => {
    expect(toolbarBadge({ ...BASE, ...input })).toEqual(expected);
  });
});

describe("statusBarCompile (design spec §6 table)", () => {
  it.each<[string, Partial<SummaryInput>, string]>([
    ["read-only example", { readOnly: true }, "Example · read-only"],
    ["idle", {}, "Not compiled"],
    ["compiling", { compiling: true }, "Compiling · strucpp 1.0.0"],
    ["clean", { outcome: outcome(clean.response) }, "Compiled 10:14:07 · 1.9 s"],
    ["errors", { outcome: outcome(mixed.response) }, "Failed 10:14:07 · 1.8 s"],
    ["typing", { outcome: outcome(clean.response), stale: true }, "Edited after last compile"],
    ["rate limited", { rateLimitSecondsLeft: 24 }, "Paused: compile limit"],
    ["503", { failure: failure("service_unavailable", 503) }, "Compile failed: 503"],
    ["504", { failure: failure("timeout", 504) }, "Compile failed: 504"],
    ["network", { failure: failure("network_error", null) }, "Compile failed: API not reachable"],
    ["offline", { online: false }, "Compiling paused: offline"],
  ])("%s", (_, input, expected) => {
    expect(statusBarCompile({ ...BASE, ...input }).label).toBe(expected);
  });
});
