import { queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";

/** How often the shell re-checks API liveness for the connection indicator. */
export const HEALTH_POLL_MS = 30_000;

/** `GET /health`: liveness and API version. */
export const healthQuery = queryOptions({
  queryKey: ["health"] as const,
  queryFn: ({ signal }) => unwrap(api.GET("/health", { signal })),
  refetchInterval: HEALTH_POLL_MS,
  retry: false,
});
