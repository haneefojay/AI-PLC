/**
 * Route rules shared by the proxy (src/proxy.ts) and the client (docs/specs/auth.md §12.1).
 * Kept free of browser and React imports so the proxy can use it.
 */

/** Pages that need a session. Everything below each prefix is protected too. */
export const PROTECTED_PREFIXES = [
  "/admin",
  "/projects",
  "/settings",
  "/playground",
  "/reports",
  "/benchmark",
  "/targets",
  "/deployments",
] as const;

/** Where a signed-in user lands when there is no usable `next`. */
export const HOME_PATH = "/projects";
export const SIGN_IN_PATH = "/sign-in";

/** Session cookie names: production uses the `__Host-` prefix (auth.md §2). */
export const SESSION_COOKIE_NAMES = ["__Host-zl_session", "zl_session"] as const;

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * The `next` parameter, accepted only as a path on this origin: it must start with exactly one
 * `/`, contain no backslash or control character, and not point back at the sign-in or sign-up
 * pages. Anything else falls back to `/projects`, so `next` cannot be an open redirect.
 */
export function safeNextPath(raw: string | null | undefined, fallback: string = HOME_PATH): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  // Browsers treat "\" like "/" in URLs ("/\evil.example" is protocol-relative).
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return fallback;
  let url: URL;
  try {
    url = new URL(raw, "http://zoralogic.invalid");
  } catch {
    return fallback;
  }
  if (url.origin !== "http://zoralogic.invalid") return fallback;
  if (url.pathname === SIGN_IN_PATH || url.pathname === "/sign-up") return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** `/sign-in?next=<path>` for a page the user was on (path and query, never the fragment). */
export function signInUrl(pathAndQuery: string, reason?: "expired"): string {
  const params = new URLSearchParams();
  const next = safeNextPath(pathAndQuery, "");
  if (next && next !== HOME_PATH) params.set("next", next.split("#", 1)[0]);
  if (reason) params.set("reason", reason);
  const query = params.toString();
  return query ? `${SIGN_IN_PATH}?${query}` : SIGN_IN_PATH;
}
