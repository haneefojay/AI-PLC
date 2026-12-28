// Sentry's envelope protocol. Construct a minimal event instead of serialising an
// exception, URL, user, request, breadcrumbs or stack (which can contain user code).
export function sentryEndpoint(value?: string) {
  if (!value) return null;
  try {
    const dsn = new URL(value);
    if (
      dsn.protocol !== "https:" ||
      dsn.password ||
      !/^[a-zA-Z0-9]+$/.test(dsn.username) ||
      !/^\/\d+$/.test(dsn.pathname)
    )
      return null;
    return new URL(
      `/api${dsn.pathname}/envelope/?sentry_key=${dsn.username}&sentry_version=7`,
      dsn.origin,
    );
  } catch {
    return null;
  }
}

export function reportBrowserFailure(
  endpoint: URL,
  area: "window.error" | "unhandledrejection",
  error: unknown,
) {
  const errorType =
    error instanceof TypeError
      ? "TypeError"
      : error instanceof RangeError
        ? "RangeError"
        : error instanceof SyntaxError
          ? "SyntaxError"
          : "Error";
  const event_id = crypto.randomUUID().replaceAll("-", "");
  const body =
    [
      { event_id },
      { type: "event" },
      {
        event_id,
        level: "error",
        platform: "javascript",
        message: area,
        tags: { error_type: errorType },
      },
    ]
      .map((item) => JSON.stringify(item))
      .join("\n") + "\n";
  void fetch(endpoint, {
    method: "POST",
    body,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    keepalive: true,
  }).catch(() => {});
}
