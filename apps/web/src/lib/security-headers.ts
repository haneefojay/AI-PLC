import { sentryEndpoint } from "./browser-errors";
/**
 * Security headers for every response of the web origin, the proxied `/api/*` included
 * (docs/specs/auth.md §12.3, ASVS 5.0 V3.4.3 to V3.4.6). A global allowlist policy (level 2);
 * `'unsafe-inline'` scripts are needed by Next.js's inline bootstrap and the theme script while
 * pages render statically. A per-response nonce policy is a B12 Candidate.
 */
export function contentSecurityPolicy(development: boolean): string {
  const sentry = sentryEndpoint(process.env.NEXT_PUBLIC_SENTRY_DSN);
  const scriptSrc = ["'self'", "'unsafe-inline'", ...(development ? ["'unsafe-eval'"] : [])];
  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    ["connect-src 'self'", sentry?.origin].filter(Boolean).join(" "),
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join("; ");
}

export function securityHeaders(development: boolean): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(development) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  ];
}
