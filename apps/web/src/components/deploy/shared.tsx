"use client";
import { statusWarnings } from "./policy";

import type { AuditEntry, Deployment } from "@aiplc/ts-contracts";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { ErrorState } from "@/components/domain/error-state";
import { useMe } from "@/components/session/session";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { auditQuery, siteQuery, statusQuery } from "@/lib/api/deploy";
import { isApiError } from "@/lib/api/errors";
import { formatDateTime } from "@/lib/time";
import { useMediaQuery } from "@/lib/use-media-query";

export function useSiteAccess() {
  const { data: me } = useMe();
  const org = me?.active_organization_id ?? "";
  const role = me?.memberships.find((m) => m.organization.id === org)?.role;
  const site = useQuery({ ...siteQuery(org), enabled: !!org });
  const wide = useMediaQuery("(min-width: 1024px)");
  const admin = role === "owner" || role === "admin";
  const local = !site.isError && site.data?.on_site === true;
  return { org, wide, site, admin, local, canManage: wide && local && admin };
}
export type Access = ReturnType<typeof useSiteAccess>;

export function RigShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <AppShell breadcrumb={<span aria-current="page">{title}</span>}>
      <div className="min-h-0 flex-1 overflow-auto text-body-md">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-panel px-4 py-3">
          <h1 className="text-headline-lg">{title}</h1>
          <Button variant="outline" asChild>
            {title === "Targets" ? (
              <Link href="/deployments">Deployments</Link>
            ) : (
              <Link href="/targets">Targets</Link>
            )}
          </Button>
        </header>
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-4 p-4 [overflow-wrap:anywhere]">
          {children}
        </div>
      </div>
    </AppShell>
  );
}

export function Issue({
  error,
  title = "Could not load data",
}: {
  error: unknown;
  title?: string;
}) {
  if (!error) return null;
  return (
    <div>
      <ErrorState title={title} error={error} />
      {isApiError(error) &&
        error.details?.map((d, i) => (
          <p key={i} className="text-danger-text">
            {String(d.message ?? d.reason ?? "Check the supplied values.")}
          </p>
        ))}
    </div>
  );
}

export function Loading() {
  return <Skeleton aria-label="Loading" aria-busy="true" className="h-14 w-full" />;
}

export function TargetHealth({ org, id }: { org: string; id: string }) {
  const status = useQuery(statusQuery(org, id));
  const s = status.data;
  return (
    <div className="grid gap-1.5">
      {status.isError ? (
        <Issue error={status.error} title="Status unavailable. The rig may still be running." />
      ) : null}
      {!s && status.isPending ? <Loading /> : null}
      {s ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={s.board_type === "simulated" ? "warning" : "outline"}>
              {s.board_type === "simulated" ? "Simulated board" : s.board_type}
            </Badge>
            <span>
              Runtime {s.runtime_version} · {s.runtime ?? "unknown"}
            </span>
            <span>Program · {s.program}</span>
            <span>Board · {s.board.replaceAll("_", " ")}</span>
            <span className="text-body-sm text-fg-muted">
              {s.checked_at ? "Last checked " + formatDateTime(s.checked_at) : "No reading yet"}
            </span>
          </div>
          {statusWarnings(s).map((m) => (
            <p
              key={m}
              className="border-l-2 border-warning-border bg-warning-surface px-2 py-1 text-warning-text"
            >
              {m}
            </p>
          ))}
        </>
      ) : null}
    </div>
  );
}

export function person(p: Deployment["requested_by"]) {
  return p.display_name ?? "Deleted account";
}
export function program(d: Deployment) {
  return d.program_name + " v" + d.program_version;
}
export function detailUrl(id: string) {
  return "/deployments?id=" + encodeURIComponent(id);
}

export function Events({ items }: { items: AuditEntry[] }) {
  return items.length ? (
    <ol className="divide-y divide-border">
      {items.map((e) => (
        <li key={e.id} className="grid gap-1 py-2 md:grid-cols-[12rem_1fr_1fr]">
          <time className="tabular-nums text-fg-muted" dateTime={e.occurred_at}>
            {formatDateTime(e.occurred_at)}
          </time>
          <div>
            <details>
              <summary className="cursor-pointer text-label-md">
                {e.type.replaceAll(".", " · ").replaceAll("_", " ")}
              </summary>
              <dl className="mt-2 space-y-1 font-mono text-code-sm">
                {Object.entries(e.details).map(([key, value]) => (
                  <div key={key}>
                    <dt className="text-fg-muted">{key.replaceAll("_", " ")}</dt>
                    <dd>{typeof value === "string" ? value : JSON.stringify(value)}</dd>
                  </div>
                ))}
              </dl>
            </details>
            {typeof e.details.deployment_id === "string" &&
            typeof e.details.program_name === "string" ? (
              <Link
                className="font-mono text-code-sm underline"
                href={detailUrl(e.details.deployment_id)}
              >
                {e.details.program_name} v{String(e.details.program_version)}
              </Link>
            ) : null}
          </div>
          <span>
            {e.actor ? person(e.actor) : "System"}
            {e.details.same_person === true ? " · Approved own request" : ""}
            {typeof e.details.mfa_method === "string"
              ? " · " + e.details.mfa_method.replaceAll("_", " ")
              : ""}
          </span>
        </li>
      ))}
    </ol>
  ) : (
    <p className="text-fg-muted">No events yet.</p>
  );
}

export function Audit({ org }: { org: string }) {
  const [entity, setEntity] = useState<"deployment" | "target">("deployment");
  const query = useInfiniteQuery(auditQuery(org, entity));
  return (
    <section className="border border-border bg-panel p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-headline-md">Audit trail</h2>
        {(["deployment", "target"] as const).map((type) => (
          <Button
            key={type}
            size="sm"
            variant={type === entity ? "secondary" : "outline"}
            aria-pressed={entity === type}
            onClick={() => setEntity(type)}
          >
            {type === "deployment" ? "Deployment events" : "Target events"}
          </Button>
        ))}
      </div>
      <Issue error={query.error} />
      {query.isPending ? (
        <Loading />
      ) : query.data ? (
        <Events items={query.data.pages.flatMap((p) => p.items)} />
      ) : null}
      {query.hasNextPage ? (
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          Older events
        </Button>
      ) : null}
    </section>
  );
}
