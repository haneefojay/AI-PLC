"use client";

import { useQuery } from "@tanstack/react-query";

import { ConnectionIndicator } from "@/components/domain/connection-indicator";
import { healthQuery } from "@/lib/api/health";
import { isApiError } from "@/lib/api/errors";

/** Header indicator for API liveness, driven by `GET /health`. */
export function ApiStatus() {
  const { data, error, isPending, isRefetching, isError } = useQuery(healthQuery);

  if (isPending) return <ConnectionIndicator status="connecting" subject="API" compact />;
  if (isError) {
    const offline = isApiError(error) && error.code === "network_error";
    return (
      <ConnectionIndicator
        status={isRefetching ? "reconnecting" : "offline"}
        subject="API"
        compact
        label={isRefetching ? undefined : offline ? "Offline" : "Unavailable"}
        detail={isApiError(error) ? error.message : undefined}
      />
    );
  }
  return (
    <ConnectionIndicator status="connected" subject="API" compact detail={`API ${data.version}`} />
  );
}
