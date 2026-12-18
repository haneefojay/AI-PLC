import type { NextConfig } from "next";

import { securityHeaders } from "./src/lib/security-headers";

// The API is served on the web app's origin: /api/* is proxied to FastAPI, so the session cookie
// is first-party and auth needs no CORS (ADR-0013). Rewrites are fixed at build time, so set
// AIPLC_API_ORIGIN before `next build` in any environment other than local development.
const apiOrigin = (process.env.AIPLC_API_ORIGIN ?? "http://localhost:8000").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders(process.env.NODE_ENV === "development"),
      },
    ];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiOrigin}/:path*` }];
  },
};

export default nextConfig;
