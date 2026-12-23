"use client";

import { useQuery } from "@tanstack/react-query";
import { FactoryIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/domain/empty-state";
import { ErrorState } from "@/components/domain/error-state";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { startText } from "@/components/plant/plant-model";
import { plantsQuery } from "@/lib/api/plants";

import { shortHash } from "./format";
import { PlantsStatusBar } from "./plants-status-bar";

/**
 * `/plants` (design spec §11.2): the reference plants as a table. A row opens the plant; the
 * catalogue has hover and focus styles but no selected state.
 */
export function PlantCatalogue() {
  const query = useQuery(plantsQuery);
  const router = useRouter();

  let body;
  if (query.isPending) {
    body = <CatalogueTable loading />;
  } else if (query.isError && !query.data) {
    body = (
      <div className="p-4">
        <ErrorState
          title="Could not load the plants"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  } else if (query.data.items.length === 0) {
    body = (
      <EmptyState
        icon={FactoryIcon}
        title="No plants loaded"
        description={
          <>
            The API loads reference plants from <code className="font-mono">plants/</code> when it
            starts, and found none, so there is nothing to verify against yet. Add a plant directory
            with a <code className="font-mono">plant.yaml</code> and restart the API (see{" "}
            <code className="font-mono">plants/README.md</code>).
          </>
        }
      />
    );
  } else {
    body = (
      <CatalogueTable>
        {query.data.items.map((p) => (
          <TableRow
            key={p.id}
            data-plant={p.id}
            className="cursor-pointer align-top focus-within:bg-sunken/60"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a")) return;
              router.push(`/plants/${p.id}`);
            }}
          >
            <TableCell className="py-2 align-top">
              <Link
                href={`/plants/${p.id}`}
                className="text-title-sm text-fg underline-offset-2 hover:underline"
              >
                {p.name}
              </Link>
              <div className="font-mono text-code-sm text-fg-muted">{p.id}</div>
            </TableCell>
            <TableCell className="max-w-140 py-2 align-top text-body-sm whitespace-normal">
              {p.description}
            </TableCell>
            <TableCell className="py-2 text-right align-top font-mono">{p.io_count}</TableCell>
            <TableCell className="py-2 align-top text-body-sm">
              <ul>
                {p.scenarios.map((s) => (
                  <li key={s.id} title={s.description}>
                    <span className="font-mono">{s.id}</span>{" "}
                    <span className="text-fg-muted">{s.duration_s.toFixed(0)} s</span>
                    {startText(s) ? (
                      <div className="pl-3 whitespace-normal text-fg-muted">
                        Starts with {startText(s)}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </TableCell>
            <TableCell className="py-2 align-top">
              <Badge
                variant="outline"
                className="font-mono font-normal"
                title={`Version ${p.version}`}
              >
                {shortHash(p.version)}
              </Badge>
            </TableCell>
          </TableRow>
        ))}
      </CatalogueTable>
    );
  }

  return (
    <AppShell
      breadcrumb={
        <span aria-current="page" className="text-fg">
          Plants
        </span>
      }
      statusBar={<PlantsStatusBar />}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <div className="shrink-0 bg-panel px-4 pt-3 pb-2.5">
          <h1 className="text-headline-md">Plants</h1>
          <p className="text-body-sm text-fg-muted">
            Reference plants that programs are verified against. Open one to see its I/O map,
            scenarios, assertions and the golden program&apos;s recorded run.
          </p>
        </div>
        <div className="border-t border-border bg-panel">{body}</div>
      </div>
    </AppShell>
  );
}

function CatalogueTable({ loading, children }: { loading?: boolean; children?: ReactNode }) {
  return (
    <Table aria-busy={loading || undefined} aria-label="Plants">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-56">Plant</TableHead>
          <TableHead>Description</TableHead>
          <TableHead className="w-14 text-right">I/O</TableHead>
          <TableHead className="w-60">Scenarios</TableHead>
          <TableHead className="w-36">Version</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading
          ? [0, 1, 2].map((i) => (
              <TableRow key={i} data-testid="catalogue-skeleton" className="hover:bg-transparent">
                {["w-48", "w-full", "w-6", "w-52", "w-28"].map((w) => (
                  <TableCell key={w} className="py-2.5">
                    <Skeleton className={`h-3 ${w}`} />
                  </TableCell>
                ))}
              </TableRow>
            ))
          : children}
      </TableBody>
    </Table>
  );
}
