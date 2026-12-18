/**
 * The API is served on the web app's own origin under /api: Next.js rewrites /api/* to the
 * FastAPI server (next.config.ts, AIPLC_API_ORIGIN). Same origin keeps the session cookie
 * first-party and needs no CORS (ADR-0013, docs/specs/auth.md §2).
 */
export const API_BASE_PATH = "/api";

/**
 * Base URL of the API for the browser client, without a trailing slash: the page's own origin
 * plus /api (absolute, so fetch implementations that cannot resolve relative URLs work too).
 */
export function apiBaseUrl(origin: string | undefined = globalThis.location?.origin): string {
  return origin ? `${origin.replace(/\/+$/, "")}${API_BASE_PATH}` : API_BASE_PATH;
}

/** URL for an API path such as "/health". */
export function apiUrl(path: string, base: string = apiBaseUrl()): string {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}
