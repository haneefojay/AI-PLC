import type { CompileResult } from "@aiplc/ts-contracts";
import { queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";

/** `toolchain.v1` source limit: 64 KiB once UTF-8 encoded (docs/specs/toolchain.md §2). */
export const MAX_SOURCE_BYTES = 64 * 1024;

/** UTF-8 size of a source, as the API measures it. */
export function sourceBytes(source: string): number {
  return new TextEncoder().encode(source).length;
}

/**
 * `GET /v1/toolchain/info`: the pinned compiler and runtime. Values come from configuration, so
 * they change only when the API is redeployed.
 */
export const toolchainInfoQuery = queryOptions({
  queryKey: ["toolchain", "info"] as const,
  queryFn: ({ signal }) => unwrap(api.GET("/v1/toolchain/info", { signal })),
  staleTime: 5 * 60_000,
});

/**
 * `POST /v1/toolchain/compile`. Resolves with the compiler's result whether or not the program
 * compiled (compile errors are a 200 result); rejects with an ApiError for 413, 422, 429, 503, 504
 * or a network failure.
 */
export function compileSource(source: string, signal?: AbortSignal): Promise<CompileResult> {
  return unwrap(api.POST("/v1/toolchain/compile", { body: { source }, signal }));
}
