import { QueryClient } from "@tanstack/react-query";

import { isApiError } from "./errors";

export const MAX_RETRIES = 3;

/**
 * Retry only what may succeed later: errors the API marks `retryable` (429, 500, 503, network
 * failures). Validation, not-found, conflict and every other 4xx fail at once.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES) return false;
  if (isApiError(error)) return error.retryable;
  return false;
}

/** Exponential backoff: 0.5 s, 1 s, 2 s … capped at 8 s. */
export function retryDelay(attempt: number): number {
  return Math.min(500 * 2 ** attempt, 8_000);
}

/**
 * Server state lives in TanStack Query; there is no global client store.
 *
 * Live run data (from F4) flows through the run-events WebSocket hook, which merges events into
 * this cache by sequence number. Do not poll run endpoints with `refetchInterval`.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        retryDelay,
        staleTime: 30_000,
        refetchOnWindowFocus: false,
      },
      mutations: {
        // Mutations are never retried automatically: a retried POST could repeat work.
        retry: false,
      },
    },
  });
}
