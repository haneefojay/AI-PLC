import type { Schemas } from "@aiplc/ts-contracts";
import { useRef, useState, type Ref } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api, unwrap } from "@/lib/api/client";
import { StaffActionDialog } from "./actions";
import {
  Data,
  Facts,
  FilterBar,
  type Filters,
  Pane,
  Rows,
  Title,
  usd,
  useCursor,
  useRead,
  utc,
} from "./shared";

export function AuditTable({
  items,
  compact = false,
}: {
  items: Schemas["AuditItem"][];
  compact?: boolean;
}) {
  return (
    <Rows
      heads={[
        "Time (UTC)",
        "Event",
        "Reason",
        ...(compact ? [] : ["Actor", "Subject", "Organisation", "Target", "Search", "OS user"]),
      ]}
      rows={items.map((a) => [
        utc(a.occurred_at),
        <code key="event">{a.event_type}</code>,
        <span key="reason" className="block min-w-24 wrap-anywhere">
          {a.reason ?? "—"}
        </span>,
        ...(compact
          ? []
          : [a.actor_user_id, a.subject_user_id, a.organization_id, a.target, a.search, a.os_user]),
      ])}
    />
  );
}
export function Audit() {
  return (
    <>
      <Title>Audit log</Title>
      <FilterBar
        fields={[
          ["event_type", "Event type"],
          ["user_id", "Actor or subject ID"],
          ["organization_id", "Organisation ID"],
        ]}
      >
        {(filters) => <AuditPage filters={filters} />}
      </FilterBar>
    </>
  );
}
function AuditPage({ filters }: { filters: Filters }) {
  const { cursor, pager } = useCursor();
  const query = useRead(["audit", filters, cursor], (signal) =>
    unwrap(api.GET("/v1/admin/audit", { signal, params: { query: { ...filters, cursor } } })),
  );
  return (
    <Pane title="Events">
      <Data query={query}>
        {(p) => (
          <>
            <AuditTable items={p.items} />
            {pager(p.next_cursor)}
          </>
        )}
      </Data>
    </Pane>
  );
}
export function Deployments() {
  const targets = useCursor(),
    deployments = useCursor();
  const query = useRead(["fleet", targets.cursor, deployments.cursor], (signal) =>
    unwrap(
      api.GET("/v1/admin/deployments", {
        signal,
        params: { query: { cursor: deployments.cursor, target_cursor: targets.cursor } },
      }),
    ),
  );
  return (
    <>
      <Title>Deployments</Title>
      <Data query={query}>
        {(p) => (
          <>
            <Pane title="Targets">
              <Rows
                heads={[
                  "Target",
                  "Site",
                  "Runtime",
                  "Board",
                  "Program status",
                  "Checked (UTC)",
                  "Organisation",
                ]}
                rows={p.targets.items.map((t) => [
                  t.id,
                  t.site_id,
                  t.runtime,
                  t.board,
                  t.program_status,
                  utc(t.checked_at),
                  t.organization_id,
                ])}
              />
              {targets.pager(p.targets.next_cursor)}
            </Pane>
            <Pane title="Deployment history">
              <Rows
                heads={["Requested (UTC)", "Status", "Deployment", "Target", "Organisation"]}
                rows={p.deployments.items.map((d) => [
                  utc(d.requested_at),
                  d.status,
                  d.id,
                  d.target_id,
                  d.organization_id,
                ])}
              />
              {deployments.pager(p.deployments.next_cursor)}
            </Pane>
          </>
        )}
      </Data>
    </>
  );
}
export const statuses: Schemas["RunStatus"][] = [
  "passed",
  "failed",
  "cancelled",
  "timed_out",
  "error",
  "queued",
  "compiling",
  "simulating",
  "evaluating",
];
export function Runs() {
  return (
    <>
      <Title>Runs</Title>
      <FilterBar
        fields={[
          ["status", "Status", statuses],
          ["mode", "Mode", ["manual", "agent"]],
          ["organization_id", "Organisation ID"],
          ["since", "From (UTC)", "datetime-local"],
          ["until", "Before (UTC)", "datetime-local"],
        ]}
      >
        {(filters) => <RunList filters={filters} />}
      </FilterBar>
    </>
  );
}
function RunList({ filters: f }: { filters: Filters }) {
  const [id, setId] = useState<string>();
  const opener = useRef<HTMLButtonElement>(null);
  const confirmationEscape = useRef<(event: KeyboardEvent) => void>(null);
  const { cursor, pager } = useCursor();
  const query = useRead(
    ["runs", f, cursor],
    (signal) =>
      unwrap(
        api.GET("/v1/admin/runs", {
          signal,
          params: {
            query: {
              cursor,
              organization_id: f.organization_id,
              mode: f.mode as Schemas["RunMode"] | undefined,
              status: f.status as Schemas["RunStatus"] | undefined,
              since: f.since ? f.since + "Z" : undefined,
              until: f.until ? f.until + "Z" : undefined,
            },
          },
        }),
      ),
    15000,
  );
  return (
    <Pane
      title="All organisations"
      action={
        <Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>
          <RefreshCw />
          Refresh
        </Button>
      }
    >
      <Data query={query}>
        {(p) => (
          <>
            <Rows
              heads={["Run ID", "Status", "Mode", "Queued (UTC)", "Organisation ID"]}
              rows={p.items.map((r) => [
                <Button
                  key={r.id}
                  variant="link"
                  className="px-0 font-mono"
                  onClick={(e) => {
                    opener.current = e.currentTarget;
                    setId(r.id);
                  }}
                >
                  {r.id}
                </Button>,
                r.status,
                r.mode,
                utc(r.enqueued_at),
                r.organization_id,
              ])}
            />
            {pager(p.next_cursor)}
          </>
        )}
      </Data>
      <Dialog
        open={!!id}
        onOpenChange={(open) => {
          if (!open) setId(undefined);
        }}
      >
        {id && (
          <DialogContent
            // Radix can focus the confirmation before its Escape listener takes over.
            onEscapeKeyDown={(event) => confirmationEscape.current?.(event)}
            onCloseAutoFocus={(e) => {
              if (opener.current?.isConnected) {
                e.preventDefault();
                opener.current.focus();
              }
            }}
            className="top-0 right-0 left-auto h-dvh translate-x-0 translate-y-0 content-start overflow-y-auto"
          >
            <DialogTitle>Run metadata</DialogTitle>
            <DialogDescription>{id}</DialogDescription>
            <Metadata id={id} confirmationEscape={confirmationEscape} />
          </DialogContent>
        )}
      </Dialog>
    </Pane>
  );
}
function Metadata({
  id,
  confirmationEscape,
}: {
  id: string;
  confirmationEscape: Ref<(event: KeyboardEvent) => void>;
}) {
  const params = { path: { run_id: id } };
  const query = useRead(
    ["runs", id],
    (signal) => unwrap(api.GET("/v1/admin/runs/{run_id}", { signal, params })),
    15000,
  );
  return (
    <Data query={query}>
      {(r) => (
        <>
          <Facts
            rows={[
              ["Status", r.status],
              ["Organisation", r.organization_id],
              ["Project ID", r.project_id],
              ["Mode", r.mode],
              ["Lane", r.lane],
              ["Verification level", r.verification_level],
              ["Failure category", r.failure_category],
              ["Failing assertions", r.failing_assertions.join(", ") || "—"],
              ["Queued (UTC)", utc(r.enqueued_at)],
              ["Started (UTC)", utc(r.started_at)],
              ["Finished (UTC)", utc(r.finished_at)],
              ["Cancellation requested (UTC)", utc(r.cancel_requested_at)],
              ["Worker", r.worker_id],
              ["Worker version", r.worker_version],
              ["Plant version", r.plant_version],
              ["Simulator version", r.simulator_version],
              ["Rounds", r.rounds],
              ["Cost (USD)", usd(r.cost_usd)],
            ]}
          />
          {["queued", "compiling", "simulating", "evaluating"].includes(r.status) &&
            !r.cancel_requested_at && (
              <StaffActionDialog
                label="Cancel run"
                escapeRef={confirmationEscape}
                target={id}
                dangerous
                effect="Stop this run without a verification verdict. A finished run cannot be changed."
                execute={(reason) =>
                  unwrap(api.POST("/v1/admin/runs/{run_id}/cancel", { params, body: { reason } }))
                }
              />
            )}
        </>
      )}
    </Data>
  );
}
