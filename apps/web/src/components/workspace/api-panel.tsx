"use client";

import { useQuery } from "@tanstack/react-query";
import { ServerIcon } from "lucide-react";

import { ErrorState } from "@/components/domain/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { healthQuery } from "@/lib/api/health";
import { apiBaseUrl } from "@/lib/api/url";

/** API status in the run log pane: proves the typed client end to end (F0, P0). */
export function ApiPanel() {
  const { data, error, isPending, isError, refetch, isRefetching } = useQuery(healthQuery);

  if (isPending) {
    return (
      <div className="flex flex-col gap-2 p-3" aria-busy="true" aria-label="Checking the API">
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-4 w-40" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-3">
        <ErrorState
          title="API check failed"
          error={error}
          onRetry={() => void refetch()}
          retrying={isRefetching}
        />
      </div>
    );
  }

  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 p-3 text-body-md">
      <dt className="flex items-center gap-1.5 text-fg-muted">
        <ServerIcon aria-hidden="true" className="size-3.5" />
        API
      </dt>
      <dd className="font-mono text-code-md">{apiBaseUrl()}</dd>
      <dt className="text-fg-muted">Status</dt>
      <dd className="font-mono text-code-md">{data.status}</dd>
      <dt className="text-fg-muted">Version</dt>
      <dd className="font-mono text-code-md">{data.version}</dd>
    </dl>
  );
}
