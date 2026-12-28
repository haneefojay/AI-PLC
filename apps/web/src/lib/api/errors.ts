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
  /** Seconds from the response's Retry-After header (429), when it gave a usable value. */
  retryAfterSeconds?: number | null;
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
  /** How long the server asked the client to wait before retrying (Retry-After), in seconds. */
  readonly retryAfterSeconds: number | null;

  constructor(init: ApiErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.code = init.code;
    this.status = init.status;
    this.retryable = init.retryable;
    this.requestId = init.requestId;
    this.details = init.details ?? null;
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
  }

  /** Build from an HTTP error response and its parsed body (which may not be an envelope). */
  static fromResponse(response: Response, body: unknown): ApiError {
    const headerRequestId = response.headers.get("X-Request-ID");
    const retryAfterSeconds = parseRetryAfter(response.headers.get("Retry-After"));
    if (isErrorResponse(body)) {
      const { error } = body;
      if (error.code === "policy_acceptance_required" && typeof window !== "undefined")
        window.dispatchEvent(new Event("zoralogic-policy-required"));
      return new ApiError({
        code: error.code,
        message: error.message,
        status: response.status,
        retryable: error.retryable,
        requestId: error.request_id || headerRequestId,
        details: error.details ?? null,
        retryAfterSeconds,
      });
    }
    const fallback = fallbackForStatus(response.status);
    return new ApiError({
      code: "invalid_response",
      message: fallback.message,
      status: response.status,
      retryable: fallback.retryable,
      requestId: headerRequestId,
      retryAfterSeconds,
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

/** The API's 404, and an id it could not even read: to a person both mean "not found". */
export function isNotFound(error: unknown): boolean {
  return isApiError(error) && (error.code === "not_found" || error.code === "validation_error");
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

/**
 * Parse a Retry-After header: delay-seconds or an HTTP date (RFC 9110 §10.2.3). Returns whole
 * seconds from `now`, never negative, or null when the header is missing or unreadable.
 */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  // An HTTP date always names the day ("Thu, 17 Dec 2026 …"); Date.parse alone accepts "-3".
  if (!/^[A-Za-z]{3},/.test(trimmed)) return null;
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - now) / 1000));
}
