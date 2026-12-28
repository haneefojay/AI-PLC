import type { Schemas } from "@aiplc/ts-contracts";
import Link from "next/link";
import { useContext } from "react";
import { Users, Monitor, Building2, ScrollText, UserRound, SlidersHorizontal } from "lucide-react";
import { Input } from "@/components/ui/input";
import { api, unwrap } from "@/lib/api/client";
import { StaffActionDialog as Action } from "./actions";
import { AuditTable } from "./activity";
import {
  Data,
  Facts,
  FilterBar,
  type Filters,
  grid,
  group,
  link,
  muted,
  Operator,
  Pane,
  Rows,
  stack,
  StatusChip,
  Title,
  usd,
  useCursor,
  useRead,
  utc,
} from "./shared";

function state(suspended: string | null) {
  return <StatusChip label={suspended ? "Suspended" : "Active"} warn={!!suspended} />;
}
export function Directory({ organizations = false }: { organizations?: boolean }) {
  return (
    <>
      <Title>{organizations ? "Organisations" : "Users"}</Title>
      <FilterBar
        fields={
          organizations
            ? [["q", "Name prefix"]]
            : [
                ["q", "Email prefix or user ID"],
                ["status", "Status", ["active", "unverified", "suspended"]],
              ]
        }
      >
        {(f) => (organizations ? <Organizations filters={f} /> : <UsersList filters={f} />)}
      </FilterBar>
    </>
  );
}
function UsersList({ filters }: { filters: Filters }) {
  const { cursor, pager } = useCursor();
  const result = useRead(["users", filters, cursor], (signal) =>
    unwrap(
      api.GET("/v1/admin/users", {
        signal,
        params: {
          query: {
            q: filters.q,
            status: filters.status as "active" | "unverified" | "suspended" | undefined,
            cursor,
          },
        },
      }),
    ),
  );
  return (
    <Pane title="User accounts" icon={Users}>
      <Data query={result}>
        {(p) => (
          <>
            <Rows
              heads={["Email", "Name", "Status", "Verified", "Created (UTC)"]}
              rows={p.items.map((u) => [
                <Link key={u.id} prefetch={false} className={link} href={"/admin/users/" + u.id}>
                  {u.email}
                </Link>,
                u.display_name,
                state(u.suspended_at),
                u.email_verified_at ? "Yes" : "No",
                utc(u.created_at),
              ])}
            />
            {pager(p.next_cursor)}
          </>
        )}
      </Data>
    </Pane>
  );
}
function Organizations({ filters }: { filters: Filters }) {
  const { cursor, pager } = useCursor();
  const result = useRead(["organizations", filters, cursor], (signal) =>
    unwrap(
      api.GET("/v1/admin/organizations", { signal, params: { query: { q: filters.q, cursor } } }),
    ),
  );
  return (
    <Pane title="Organisation directory" icon={Building2}>
      <Data query={result}>
        {(p) => (
          <>
            <Rows
              heads={["Name", "Type", "Status", "Created (UTC)"]}
              rows={p.items.map((o) => [
                <Link
                  key={o.id}
                  prefetch={false}
                  className={link}
                  href={"/admin/organizations/" + o.id}
                >
                  {o.name}
                </Link>,
                o.personal ? "Personal" : "Team",
                state(o.suspended_at),
                utc(o.created_at),
              ])}
            />
            {pager(p.next_cursor)}
          </>
        )}
      </Data>
    </Pane>
  );
}
const limits: [Schemas["UsageKey"], string][] = [
  ["runs.daily", "Daily runs"],
  ["runs.concurrent", "Concurrent runs"],
  ["runs.long_concurrent", "Concurrent long runs"],
];
function Limits({
  target,
  overrides,
  save,
}: {
  target: string;
  overrides: Record<string, number>;
  save?: (body: Schemas["LimitChange"]) => Promise<unknown>;
}) {
  return (
    <Pane title="Run limits" icon={SlidersHorizontal}>
      <Facts
        rows={limits.map(([key, label]) => [
          label,
          <div key={key} className={group}>
            <code>{overrides[key] ?? "Default"}</code>
            {save && (
              <Action
                label={"Edit " + label.toLowerCase()}
                shortLabel="Edit"
                target={target}
                effect="Set an override in runs. Leave blank to restore the default. Zero prevents new runs under this limit."
                fields={
                  <label>
                    {label}
                    <Input
                      name="limit"
                      type="number"
                      step={1}
                      min={0}
                      max={2147483647}
                      defaultValue={overrides[key]}
                    />
                  </label>
                }
                execute={(reason, f) =>
                  save({ reason, key, value: f.get("limit") ? Number(f.get("limit")) : null })
                }
              />
            )}
          </div>,
        ])}
      />
    </Pane>
  );
}
function Subject({
  name,
  record,
  kind,
}: {
  name: string;
  record: Schemas["Customer"] | Schemas["OrgItem"];
  kind: string;
}) {
  return (
    <div>
      <div className={group}>
        <h1 className="text-headline-lg wrap-anywhere">{name}</h1>
        {state(record.suspended_at)}
      </div>
      <p className={muted}>
        {kind} · <code className="wrap-anywhere">{record.id}</code>
      </p>
      {record.suspended_at && (
        <p className="text-warning-text">
          Suspended {utc(record.suspended_at)} UTC · {record.suspension_reason}
        </p>
      )}
    </div>
  );
}
export function UserDetail({ id }: { id: string }) {
  const staff = useContext(Operator).staffIds.has(id);
  const params = { path: { user_id: id } };
  const result = useRead(["users", id], (signal) =>
    unwrap(api.GET("/v1/admin/users/{user_id}", { params, signal })),
  );
  return (
    <Data query={result}>
      {(u) => (
        <>
          <div className={group + " justify-between"}>
            <Subject name={u.display_name} record={u} kind={staff ? "Staff account" : "User"} />
            {u.deletion_pending ? (
              <StatusChip label="Deletion pending" warn />
            ) : (
              !staff && (
                <Action
                  dangerous
                  label="Schedule deletion"
                  target={u.email}
                  effect="Sign out this user everywhere. They can cancel by email within seven days. After that their personal workspace and account will be removed when safe. Shared work remains."
                  execute={(reason) =>
                    unwrap(
                      api.POST("/v1/admin/users/{user_id}/deletion", { params, body: { reason } }),
                    )
                  }
                />
              )
            )}
            {!staff &&
              (u.suspended_at ? (
                <Action
                  label="Reactivate user"
                  target={u.email}
                  effect="Restore sign-in. Previous sessions stay revoked."
                  execute={(reason) =>
                    unwrap(
                      api.POST("/v1/admin/users/{user_id}/reactivate", {
                        params,
                        body: { reason },
                      }),
                    )
                  }
                />
              ) : (
                <Action
                  dangerous
                  label="Suspend user"
                  target={u.email}
                  effect="End all sessions, cancel pending MFA recovery and block sign-in. Memberships and projects remain unchanged."
                  execute={(reason) =>
                    unwrap(
                      api.POST("/v1/admin/users/{user_id}/suspend", { params, body: { reason } }),
                    )
                  }
                />
              ))}
          </div>
          <div className={grid}>
            <div className={stack}>
              <Pane title={"Memberships (" + u.memberships.length + ")"} icon={Users}>
                <Rows
                  heads={["Organisation", "Role"]}
                  rows={u.memberships.map((m) => [
                    <Link
                      className={link}
                      key={m.organization_id}
                      href={"/admin/organizations/" + m.organization_id}
                    >
                      {m.name}
                    </Link>,
                    m.role,
                  ])}
                />
              </Pane>
              <Pane
                title={"Sessions (" + u.session_count + ")"}
                icon={Monitor}
                action={
                  !staff &&
                  u.session_count > 0 && (
                    <Action
                      support
                      dangerous
                      label="End sessions"
                      target={u.email}
                      effect="Sign this user out on every device. They can sign in again."
                      execute={(reason) =>
                        unwrap(
                          api.POST("/v1/admin/users/{user_id}/sessions/revoke", {
                            params,
                            body: { reason },
                          }),
                        )
                      }
                    />
                  )
                }
              >
                <Rows
                  heads={["IP address", "User agent", "Last active (UTC)"]}
                  rows={u.sessions.map((s) => [
                    s.ip_address,
                    <span key="ua" className="block max-w-64 wrap-anywhere">
                      {s.user_agent}
                    </span>,
                    utc(s.last_seen_at),
                  ])}
                />
              </Pane>
              <Pane title="Recent audit events" icon={ScrollText}>
                <AuditTable items={u.recent_audit} compact />
              </Pane>
            </div>
            <div className={stack}>
              <Pane title="Account details" icon={UserRound}>
                <Facts
                  rows={[
                    ["Email", u.email],
                    [
                      "Email verified (UTC)",
                      u.email_verified_at ? utc(u.email_verified_at) : "Unverified",
                    ],
                    ["Two-step verification", u.mfa_enabled ? "Enabled" : "Disabled"],
                    ["Recovery", u.recovery_pending ? "Pending" : "No pending request"],
                    ["Created (UTC)", utc(u.created_at)],
                    ["Last active (UTC)", utc(u.last_activity)],
                    ["AI spend this month", usd(u.month_usd)],
                  ]}
                />
                {!staff && !u.suspended_at && !u.deletion_pending && (
                  <div className={group + " p-3"}>
                    {!u.email_verified_at && (
                      <Action
                        support
                        label="Resend verification"
                        target={u.email}
                        effect="Send a new email verification link."
                        execute={(reason) =>
                          unwrap(
                            api.POST("/v1/admin/users/{user_id}/verification-email", {
                              params,
                              body: { reason },
                            }),
                          )
                        }
                      />
                    )}
                    <Action
                      support
                      label="Send password reset"
                      target={u.email}
                      effect="Send a password reset link to this account."
                      execute={(reason) =>
                        unwrap(
                          api.POST("/v1/admin/users/{user_id}/password-reset-email", {
                            params,
                            body: { reason },
                          }),
                        )
                      }
                    />
                    {u.recovery_pending ? (
                      <Action
                        label="Cancel MFA reset"
                        target={u.email}
                        effect="Stop the pending recovery. The current authenticator remains enabled."
                        execute={(reason) =>
                          unwrap(
                            api.DELETE("/v1/admin/users/{user_id}/mfa-reset", {
                              params,
                              body: { reason },
                            }),
                          )
                        }
                      />
                    ) : (
                      u.mfa_enabled && (
                        <Action
                          label="Start MFA reset"
                          target={u.email}
                          effect="Email a single-use link. After password confirmation and a 24-hour cancellation period, MFA and recovery codes are removed and all sessions end."
                          execute={(reason) =>
                            unwrap(
                              api.POST("/v1/admin/users/{user_id}/mfa-reset", {
                                params,
                                body: { reason },
                              }),
                            )
                          }
                        />
                      )
                    )}
                  </div>
                )}
              </Pane>
              <Limits
                target={u.email}
                overrides={u.overrides}
                save={
                  staff
                    ? undefined
                    : (body) =>
                        unwrap(api.PUT("/v1/admin/users/{user_id}/limits", { params, body }))
                }
              />
              <p className={muted}>This view is recorded in the audit log.</p>
            </div>
          </div>
        </>
      )}
    </Data>
  );
}
export function OrgDetail({ id }: { id: string }) {
  const params = { path: { organization_id: id } };
  const query = useRead(["organizations", id], (signal) =>
    unwrap(api.GET("/v1/admin/organizations/{organization_id}", { params, signal })),
  );
  return (
    <Data query={query}>
      {(o) => (
        <>
          <div className={group + " justify-between"}>
            <Subject name={o.name} record={o} kind="Organisation" />
            {o.suspended_at ? (
              <Action
                label="Reactivate organisation"
                target={o.name + " · " + o.id}
                effect="Allow members to start work again. Cancelled runs remain cancelled."
                execute={(reason) =>
                  unwrap(
                    api.POST("/v1/admin/organizations/{organization_id}/reactivate", {
                      params,
                      body: { reason },
                    }),
                  )
                }
              />
            ) : (
              <Action
                dangerous
                label="Suspend organisation"
                target={o.name + " · " + o.id}
                effect="Cancel queued runs and block new runs, AI calls, invitations and deployments. Members can still sign in and read."
                execute={(reason) =>
                  unwrap(
                    api.POST("/v1/admin/organizations/{organization_id}/suspend", {
                      params,
                      body: { reason },
                    }),
                  )
                }
              />
            )}
          </div>
          <div className={grid}>
            <div className={stack}>
              <Pane title={"Members (" + o.members.length + ")"} icon={Users}>
                <Rows
                  heads={["Email", "Role"]}
                  rows={o.members.map((m) => [
                    <Link className={link} key={m.user_id} href={"/admin/users/" + m.user_id}>
                      {m.email}
                    </Link>,
                    m.role,
                  ])}
                />
              </Pane>
              <Pane title="Runs by status">
                <Rows heads={["Status", "Runs"]} rows={Object.entries(o.runs)} numeric={[1]} />
              </Pane>
              <Pane title="Deployments by status">
                <Rows
                  heads={["Status", "Deployments"]}
                  rows={Object.entries(o.deployments)}
                  numeric={[1]}
                />
              </Pane>
            </div>
            <div className={stack}>
              <Pane title="Organisation details" icon={Building2}>
                <Facts
                  rows={[
                    ["Type", o.personal ? "Personal" : "Team"],
                    ["Created (UTC)", utc(o.created_at)],
                    ["Projects", o.projects],
                    ["AI spend this month", usd(o.month_usd)],
                  ]}
                />
              </Pane>
              <Limits
                target={o.name + " · " + o.id}
                overrides={o.overrides}
                save={(body) =>
                  unwrap(
                    api.PUT("/v1/admin/organizations/{organization_id}/limits", { params, body }),
                  )
                }
              />
              <p className={muted}>This view is recorded in the audit log.</p>
            </div>
          </div>
        </>
      )}
    </Data>
  );
}
