"use client";
import { canStop } from "./policy";
import type { Deployment, DeploymentDetail } from "@aiplc/ts-contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { deploymentQuery, listQuery, rigKey, stopDeployment } from "@/lib/api/deploy";
import { formatDateTime } from "@/lib/time";
import { Approval } from "./approval";
import { Request } from "./request";
import {
  type Access,
  Audit,
  detailUrl,
  Events,
  Issue,
  Loading,
  person,
  program,
  RigShell,
  TargetHealth,
  useSiteAccess,
} from "./shared";

function Stop({ d }: { d: Deployment }) {
  const cache = useQueryClient();
  const [late, setLate] = useState(false);
  const stop = useMutation({
    mutationFn: () => stopDeployment(d.id),
    onSettled: () => cache.invalidateQueries({ queryKey: rigKey }),
  });
  const start = d.stop_requested_at ?? stop.data?.stop_requested_at;
  const sent = stop.submittedAt;
  const stopping = d.status === "deploying" || d.status === "running";
  useEffect(() => {
    if (!stopping || (!start && !sent)) return;
    const requestedAt = start ? Date.parse(start) : sent;
    const timer = setTimeout(
      () => setLate(true),
      Math.max(0, (sent ? Math.min(sent, requestedAt) : requestedAt) + 10000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [start, sent, stopping]);
  if (!canStop(d)) return null;
  const unconfirmed = stopping && (late || d.stop_state === "unconfirmed");
  return (
    <div className="grid justify-items-start gap-1">
      <Button
        size="sm"
        variant={stopping ? "destructive" : "outline"}
        disabled={stop.isPending}
        onClick={() => stop.mutate()}
        aria-label={(stopping ? "Stop rig" : "Withdraw request") + " · " + program(d)}
      >
        {stopping ? "Stop rig" : "Withdraw request"}
      </Button>
      {unconfirmed ? (
        <strong role="alert" className="text-danger-text">
          Stop unconfirmed. Use the emergency stop now.
        </strong>
      ) : stopping && (start || stop.isPending) ? (
        <span role="status">Waiting for stop confirmation…</span>
      ) : null}
      <Issue
        title={
          stopping ? "Stop not confirmed. Use the emergency stop." : "Withdrawal not confirmed"
        }
        error={stop.error}
      />
    </div>
  );
}

function RecordSummary({ d }: { d: Deployment }) {
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={detailUrl(d.id)} className="font-mono text-label-md underline">
          {program(d)}
        </Link>
        <Badge
          variant={
            d.status === "failed" ? "danger" : d.status === "requested" ? "action" : "neutral"
          }
        >
          {d.status}
        </Badge>
        {d.board_type === "simulated" ? <Badge variant="warning">Simulated board</Badge> : null}
      </div>
      <p>
        {d.target_name} · v{d.target_version} · Requested by {person(d.requested_by)} ·{" "}
        {formatDateTime(d.requested_at)}
      </p>
      {d.approved_by && d.approved_at ? (
        <p>
          Approved by {person(d.approved_by)} · {formatDateTime(d.approved_at)}
          {d.same_person ? " · Approved own request" : ""}
        </p>
      ) : null}
      {d.started_at ? (
        <p>
          Started {formatDateTime(d.started_at)}
          {d.ended_at ? " · Ended " + formatDateTime(d.ended_at) : ""}
        </p>
      ) : null}
      {d.failure ? (
        <p className="text-danger-text">Failure · {d.failure.replaceAll("_", " ")}</p>
      ) : null}
      {d.stop_reason ? (
        <p>
          Stop reason · {d.stop_reason}
          {d.stopped_by ? " · " + person(d.stopped_by) : ""}
        </p>
      ) : null}
      {d.status === "stopped" && !d.cleared && d.stop_reason !== "withdrawn" ? (
        <p className="text-warning-text">Runtime clearance has not been confirmed.</p>
      ) : null}
    </div>
  );
}

function Detail({ d, access }: { d: DeploymentDetail; access: Access }) {
  return (
    <section className="grid gap-3 border border-border-strong bg-panel p-3">
      <h2 className="text-headline-md">Deployment details</h2>
      <div className="flex flex-wrap justify-between gap-2">
        <RecordSummary d={d} />
        <Stop d={d} />
      </div>
      <p className="font-mono text-code-sm">{d.program_sha256}</p>
      <p>
        <Link href={"/reports/" + d.run_id} className="underline">
          Passed verification · View report
        </Link>
        {d.replaces ? (
          <>
            {" "}
            ·{" "}
            <Link href={detailUrl(d.replaces)} className="underline">
              Replaced deployment
            </Link>
          </>
        ) : null}
      </p>
      <TargetHealth org={access.org} id={d.target_id} />
      {d.status === "requested" ? (
        <div className="grid justify-items-start gap-2">
          <p>Compatibility passed · Request expires {formatDateTime(d.expires_at)}</p>
          <Issue error={access.site.error} />
          <Approval deployment={d} access={access} />
        </div>
      ) : null}
      <h3 className="text-label-md">Deployment history</h3>
      <Events items={d.history} />
    </section>
  );
}

function Records({ access }: { access: Access }) {
  const params = useSearchParams();
  const id = params.get("id");
  const run = params.get("run");
  const project = params.get("project") || undefined;
  const target = params.get("target") || undefined;
  const detail = useQuery(deploymentQuery(access.org, id ?? ""));
  const list = useInfiniteQuery(listQuery(access.org, project, target));
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      {id ? (
        <>
          <Issue
            title={
              detail.data
                ? "Update failed. Showing last known deployment."
                : "Could not load deployment"
            }
            error={detail.error}
          />
          {detail.isPending ? (
            <Loading />
          ) : detail.data ? (
            <Detail key={id} d={detail.data} access={access} />
          ) : null}
        </>
      ) : run ? (
        <Request key={run} runId={run} access={access} />
      ) : null}
      <section className="border border-border bg-panel p-3">
        <div className="flex flex-wrap justify-between gap-2">
          <h2 className="text-headline-md">
            {project ? "Project deployments" : target ? "Target deployments" : "Deployment log"}
          </h2>
          {project || target || id || run ? (
            <Link className="underline" href="/deployments">
              All deployments
            </Link>
          ) : null}
        </div>
        <p className="my-2 text-fg-muted">
          Running is the last confirmed state. Open a deployment for live target status. Stop rig
          also withdraws an approved replacement.
        </p>
        <Issue title="Could not refresh deployments" error={list.error} />
        {list.isPending ? (
          <Loading />
        ) : list.data && !items.length ? (
          <p>No deployments yet. Open a passed run to request one.</p>
        ) : null}
        <ol className="divide-y divide-border">
          {items.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <RecordSummary d={d} />
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link href={detailUrl(d.id)}>
                    {d.status === "requested" ? "Review request" : "Details"}
                  </Link>
                </Button>
                {detail.data?.id !== d.id ? <Stop d={d} /> : null}
              </div>
            </li>
          ))}
        </ol>
        {list.hasNextPage ? (
          <Button
            variant="outline"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            Older deployments
          </Button>
        ) : null}
      </section>
      <Audit org={access.org} />
    </>
  );
}

export function Deployments() {
  const access = useSiteAccess();
  return (
    <RigShell title="Deployments">
      {access.org ? <Records key={access.org} access={access} /> : <Loading />}
    </RigShell>
  );
}
