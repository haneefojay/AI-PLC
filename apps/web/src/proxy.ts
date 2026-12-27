import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE_NAMES, signInUrl } from "@/lib/session/routes";

/**
 * Protected pages redirect to sign-in before rendering when the browser has no session cookie
 * (docs/specs/auth.md §12.1). This is only a convenience that avoids a flash of an empty page:
 * the API checks the session on every call, and a `401` from any call is handled in the client.
 */
export function proxy(request: NextRequest) {
  const hasSession = SESSION_COOKIE_NAMES.some((name) => request.cookies.has(name));
  if (hasSession) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  return NextResponse.redirect(new URL(signInUrl(`${pathname}${search}`), request.url));
}

export const config = {
  // Keep in step with PROTECTED_PREFIXES in src/lib/session/routes.ts (matchers must be literals).
  matcher: [
    "/admin/:path*",
    "/projects/:path*",
    "/settings/:path*",
    "/playground/:path*",
    "/reports/:path*",
    "/benchmark/:path*",
    "/targets/:path*",
    "/deployments/:path*",
  ],
};
