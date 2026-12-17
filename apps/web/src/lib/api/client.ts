import type { paths } from "@aiplc/ts-contracts";
import createClient, { type Client, type Middleware } from "openapi-fetch";

import { ApiError } from "./errors";
import { newRequestId } from "./request-id";
import { apiBaseUrl } from "./url";

export type ApiClient = Client<paths>;

export interface ApiClientOptions {
  baseUrl?: string;
  fetch?: (input: Request) => Promise<Response>;
}

/** Sends an X-Request-ID with every request unless the caller set one. */
export const requestIdMiddleware: Middleware = {
  onRequest({ request }) {
    if (!request.headers.has("X-Request-ID")) {
      request.headers.set("X-Request-ID", newRequestId());
    }
    return request;
  },
};

/** A typed client for the Zoralogic API, generated from apps/api/openapi.json. */
export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const client = createClient<paths>({
    baseUrl: options.baseUrl ?? apiBaseUrl(),
    // Resolve fetch at call time so tests and polyfills that replace globalThis.fetch are honoured.
    fetch: options.fetch ?? ((input) => globalThis.fetch(input)),
  });
  client.use(requestIdMiddleware);
  return client;
}

/** The shared browser client. */
export const api = createApiClient();

/** The shape openapi-fetch resolves to: data on success, error (parsed body) otherwise. */
interface FetchResult {
  data?: unknown;
  error?: unknown;
  response: Response;
}

/**
 * Await an openapi-fetch call and return its data, or throw an ApiError for an error response or a
 * network failure. Query functions use this so TanStack Query sees one error type.
 *
 * ```ts
 * const health = await unwrap(api.GET("/health"));
 * ```
 */
export async function unwrap<R extends FetchResult>(
  call: Promise<R>,
): Promise<Exclude<R["data"], undefined>> {
  let result: R;
  try {
    result = await call;
  } catch (cause) {
    throw ApiError.fromNetworkError(cause);
  }
  if (result.error !== undefined || !result.response.ok) {
    throw ApiError.fromResponse(result.response, result.error);
  }
  return result.data as Exclude<R["data"], undefined>;
}
