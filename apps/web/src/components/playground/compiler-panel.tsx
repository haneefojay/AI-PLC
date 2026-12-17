"use client";

import type { ToolchainInfo } from "@aiplc/ts-contracts";
import { useQuery } from "@tanstack/react-query";

import { ErrorState } from "@/components/domain/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { toolchainInfoQuery } from "@/lib/api/toolchain";

/**
 * The Compiler tab (design spec §6): which compiler and runtime the API pins, from
 * `GET /v1/toolchain/info`. It answers even when Docker is down, so it also helps when compiles fail.
 */
export function CompilerPanel() {
  const { data, error, isPending, isError, refetch, isRefetching } = useQuery(toolchainInfoQuery);

  if (isPending) {
    return (
      <div
        className="flex flex-col gap-2 p-3"
        aria-busy="true"
        aria-label="Loading compiler details"
      >
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-4 w-80" />
        <Skeleton className="h-4 w-64" />
      </div>
    );
  }
  if (isError) {
    return (
      <div className="p-3">
        <ErrorState
          title="Could not load the compiler details"
          error={error}
          onRetry={() => void refetch()}
          retrying={isRefetching}
        />
      </div>
    );
  }
  return <ToolchainDetails info={data} />;
}

export function ToolchainDetails({ info }: { info: ToolchainInfo }) {
  const rows = [
    { role: "Compiler", component: info.compiler },
    { role: "Runtime", component: info.runtime },
  ];
  return (
    <div className="flex flex-col gap-3 p-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body-md">
        {rows.map(({ role, component }) => (
          <div key={role} className="contents">
            <dt className="text-fg-muted">{role}</dt>
            <dd className="text-fg">
              <span className="font-mono text-code-md">
                {component.name} {component.version}
              </span>
              <span className="block font-mono text-code-sm break-all text-fg-muted">
                {component.image}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="max-w-prose text-body-sm text-fg-muted">
        Every program is compiled by this pinned compiler in an isolated sandbox. Each result in
        Problems names the compiler version that produced it.
      </p>
    </div>
  );
}
