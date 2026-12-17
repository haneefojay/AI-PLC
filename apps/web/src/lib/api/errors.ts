import type { ErrorCode, ErrorResponse } from "@aiplc/ts-contracts";

/**
 * Codes the client produces itself when there is no usable error envelope:
 * - `network_error`: the request never got a response (offline, DNS, CORS, aborted).
 * - `invalid_response`: a response arrived but was not the canonical envelope.
 */
export type ClientErrorCode = "network_error" | "invalid_response";

/**
 * A server code from docs/specs/api-conventions.md §3, or a client-side code. The API may add new
 * codes ("existing codes never change meaning"), so unknown strings are kept rather than dropped.
 */
export type ApiErrorCode = ErrorCode | ClientErrorCode | (string & {});

export interface ApiErrorInit {
  code: ApiErrorCode;
  message: string;
  status: number | null;
  retryable: boolean;
  requestId: string | null;
  details?: Record<string, unknown>[] | null;
  cause?: unknown;
}

/** Every failed API call surfaces as an ApiError; UI branches on `code` and `retryable`. */
export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly code: ApiErrorCode;
  /** HTTP status, or null when no response arrived. */
  readonly status: number | null;
  /** Whether repeating the same request later may succeed. */
  readonly retryable: boolean;
  /** The request's X-Request-ID, for tracing a user-reported error in the API logs. */
  readonly requestId: string | null;
  readonly details: Record<string, unknown>[] | null;

  constructor(init: ApiErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.code = init.code;
    this.status = init.status;
    this.retryable = init.retryable;
    this.requestId = init.requestId;
    this.details = init.details ?? null;
  }

  /** Build from an HTTP error response and its parsed body (which may not be an envelope). */
  static fromResponse(response: Response, body: unknown): ApiError {
    const headerRequestId = response.headers.get("X-Request-ID");
    if (isErrorResponse(body)) {
      const { error } = body;
      return new ApiError({
        code: error.code,
        message: error.message,
        status: response.status,
        retryable: error.retryable,
        requestId: error.request_id || headerRequestId,
        details: error.details ?? null,
      });
    }
    const fallback = fallbackForStatus(response.status);
    return new ApiError({
      code: "invalid_response",
      message: fallback.message,
      status: response.status,
      retryable: fallback.retryable,
      requestId: headerRequestId,
    });
  }

  /** Build from a fetch that rejected before any response arrived. */
  static fromNetworkError(cause: unknown, requestId: string | null = null): ApiError {
    return new ApiError({
      code: "network_error",
      message: "Could not reach the Zoralogic API. Check your connection and try again.",
      status: null,
      retryable: true,
      requestId,
      cause,
    });
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** Narrow an unknown parsed body to the canonical error envelope. */
export function isErrorResponse(body: unknown): body is ErrorResponse {
  if (typeof body !== "object" || body === null || !("error" in body)) return false;
  const error = (body as { error: unknown }).error;
  if (typeof error !== "object" || error === null) return false;
  const e = error as Record<string, unknown>;
  return (
    typeof e.code === "string" &&
    typeof e.message === "string" &&
    typeof e.retryable === "boolean" &&
    typeof e.request_id === "string" &&
    (e.details === undefined || e.details === null || Array.isArray(e.details))
  );
}

function fallbackForStatus(status: number): { message: string; retryable: boolean } {
  if (status === 429 || status >= 500) {
    return {
      message: `The API returned an unexpected response (HTTP ${status}). Try again shortly.`,
      retryable: true,
    };
  }
  return {
    message: `The API returned an unexpected response (HTTP ${status}).`,
    retryable: false,
  };
}
