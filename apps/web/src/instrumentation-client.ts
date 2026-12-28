import { reportBrowserFailure, sentryEndpoint } from "./lib/browser-errors";

const endpoint = sentryEndpoint(process.env.NEXT_PUBLIC_SENTRY_DSN);
if (endpoint && window.isSecureContext) {
  window.addEventListener("error", (event) =>
    reportBrowserFailure(endpoint, "window.error", event.error),
  );
  window.addEventListener("unhandledrejection", (event) =>
    reportBrowserFailure(endpoint, "unhandledrejection", event.reason),
  );
}
