import type {
  BenchmarkComparison,
  BenchmarkSummaryDetail,
  BenchmarkSummaryItem,
} from "@aiplc/ts-contracts";
import { queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";

/** `benchmark.v1` (docs/specs/benchmark.md §7): published results only, read only. */

/** Newest first. Empty until a paid run has been published. */
export const benchmarkListQuery = queryOptions({
  queryKey: ["benchmark", "list"] as const,
  staleTime: 5 * 60_000,
  queryFn: async ({ signal }): Promise<BenchmarkSummaryItem[]> =>
    (await unwrap(api.GET("/v1/benchmark/summaries", { signal }))).items,
});

/** A published result never changes. */
export function benchmarkQuery(id: string) {
  return queryOptions({
    queryKey: ["benchmark", "detail", id] as const,
    queryFn: ({ signal }): Promise<BenchmarkSummaryDetail> =>
      unwrap(
        api.GET("/v1/benchmark/summaries/{summary_id}", {
          params: { path: { summary_id: id } },
          signal,
        }),
      ),
    staleTime: Infinity,
  });
}

/** Ordered publication IDs. Changing the order reverses the reported difference. */
export function benchmarkComparisonQuery(left: string, right: string) {
  return queryOptions({
    queryKey: ["benchmark", "comparison", left, right] as const,
    queryFn: ({ signal }): Promise<BenchmarkComparison> =>
      unwrap(api.GET("/v1/benchmark/comparisons", { params: { query: { left, right } }, signal })),
    staleTime: Infinity,
  });
}
