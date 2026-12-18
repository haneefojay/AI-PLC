import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";

import { type ApiError, isApiError } from "./errors";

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

/** A `401 unauthorized` from any call: the session is missing, expired or revoked. */
export function isUnauthorized(error: unknown): error is ApiError {
  return isApiError(error) && error.code === "unauthorized";
}

export interface QueryClientOptions {
  /**
   * Called when any query or mutation fails with `401 unauthorized` (docs/specs/auth.md §12.1).
   * The session provider clears client state and sends the user to sign in.
   */
  onUnauthorized?: (error: ApiError) => void;
}

/**
 * Server state lives in TanStack Query; there is no global client store.
 *
 * Live run data (from F4) flows through the run-events WebSocket hook, which merges events into
 * this cache by sequence number. Do not poll run endpoints with `refetchInterval`.
 */
export function createQueryClient(options: QueryClientOptions = {}): QueryClient {
  const onError = (error: unknown) => {
    if (isUnauthorized(error)) options.onUnauthorized?.(error);
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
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
