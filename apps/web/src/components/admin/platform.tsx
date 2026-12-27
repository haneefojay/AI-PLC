import type { Schemas } from "@aiplc/ts-contracts";
import Link from "next/link";
import { useContext } from "react";
import {
  Activity,
  Building2,
  ChartNoAxesCombined,
  Cpu,
  Folder,
  ListChecks,
  MailPlus,
  Monitor,
  SlidersHorizontal,
  Users,
  type LucideIcon,
} from "lucide-react";
import { api, unwrap } from "@/lib/api/client";
import { Input } from "@/components/ui/input";
import { StaffActionDialog as Action } from "./actions";
import { statuses } from "./activity";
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
  select,
  stack,
  StatusChip,
  Title,
  usd,
  useCursor,
  useRead,
  utc,
} from "./shared";

function MetricTile({
  name,
  value,
  detail,
  icon: Icon,
}: {
  name: string;
  value: number;
  detail: string;
  icon: LucideIcon;
}) {
  return (
    <div className="px-3 py-1 xl:px-5">
      <div className={group + " text-fg-muted"}>
        <Icon size={16} />
        {name}
      </div>
      <div className="my-1 font-mono text-headline-lg tabular-nums">{value.toLocaleString()}</div>
      <p className={muted}>{detail}</p>
    </div>
  );
}
const switchState = (paused: boolean) => (
  <StatusChip label={paused ? "Paused" : "Enabled"} warn={paused} />
);
function Bar({ value, max }: { value: number; max: number }) {
  return (
    <div aria-hidden className="h-1.5 min-w-20 rounded-sm bg-sunken">
      <div
        className="h-full rounded-sm bg-fg-muted"
        style={{ width: (max ? Math.min(100, (value * 100) / max) : 0) + "%" }}
      />
    </div>
  );
}
function Budget({ b, edit = false }: { b: Schemas["BudgetInfo"]; edit?: boolean }) {
  return (
    <Pane
      title="Monthly AI budget"
      icon={ChartNoAxesCombined}
      action={
        edit && (
          <Action
            label="Set budget"
            target="All organisations"
            effect="Change the global monthly AI budget in USD. Outstanding reservations count towards the limit."
            fields={
              <label>
                Monthly budget (USD)
                <Input
                  name="amount"
                  type="number"
                  required
                  min={0}
                  max={1e9}
                  step="0.000001"
                  defaultValue={b.monthly_usd}
                />
              </label>
            }
            execute={(reason, data) =>
              unwrap(
                api.PUT("/v1/admin/usage/budget", {
                  body: { reason, monthly_usd: Number(data.get("amount")) },
                }),
              )
            }
          />
        )
      }
    >
      <div className="grid gap-3 p-4">
        <div className={group + " justify-between"}>
          <span>
            <strong className="font-mono text-headline-lg">{usd(b.month_usd)}</strong> of{" "}
            {usd(b.monthly_usd)}
          </span>
          <code>
            {b.monthly_usd ? ((100 * b.month_usd) / b.monthly_usd).toFixed(1) + "%" : "Zero budget"}
          </code>
        </div>
        <Bar value={b.month_usd} max={b.monthly_usd} />
        <div className={group + " justify-between"}>
          <span>
            Today <code>{usd(b.today_usd)}</code>
          </span>
          <span>
            {b.monthly_usd < b.month_usd ? "Over budget" : "Remaining"}{" "}
            <code>{usd(Math.abs(b.monthly_usd - b.month_usd))}</code>
          </span>
        </div>
        <p className={muted}>Current month · USD · Includes outstanding reservations.</p>
      </div>
    </Pane>
  );
}
export function Overview() {
  const q = useRead(
    ["overview"],
    (signal) => unwrap(api.GET("/v1/admin/overview", { signal })),
    30000,
  );
  return (
    <>
      <Title
        action={
          <span className={muted}>
            {q.dataUpdatedAt
              ? "Updated " + utc(new Date(q.dataUpdatedAt).toISOString()) + " UTC · "
              : ""}
            Every 30 s
          </span>
        }
      >
        Platform overview
      </Title>
      <Data query={q}>
        {(o) => {
          const sum = (counts: Record<string, number>) =>
            Object.values(counts).reduce((a, b) => a + b, 0);
          const today = sum(o.runs_today);
          return (
            <>
              <div className="grid grid-cols-2 gap-y-3 divide-x rounded border bg-panel py-3 lg:grid-cols-4">
                <MetricTile
                  icon={Users}
                  name="Users"
                  value={o.users.total}
                  detail={o.users.verified + " verified · " + o.users.suspended + " suspended"}
                />
                <MetricTile
                  icon={Building2}
                  name="Organisations"
                  value={o.organizations}
                  detail="Including personal accounts"
                />
                <MetricTile
                  icon={Folder}
                  name="Projects"
                  value={o.projects}
                  detail="Across all organisations"
                />
                <MetricTile
                  icon={ListChecks}
                  name="Runs today"
                  value={today}
                  detail={o.queue_depth + " queued"}
                />
              </div>
              <div className={grid}>
                <div className={stack}>
                  <Pane title="Run status" icon={ListChecks}>
                    <Rows
                      heads={["Status", "Share today", "Today", "This month"]}
                      numeric={[2, 3]}
                      rows={[
                        ...statuses.map((s) => [
                          s.charAt(0).toUpperCase() + s.slice(1).replace("_", " "),
                          <Bar key={s} value={o.runs_today[s] ?? 0} max={today} />,
                          o.runs_today[s] ?? 0,
                          o.runs_month[s] ?? 0,
                        ]),
                        ["Total", null, today, sum(o.runs_month)],
                      ]}
                    />
                  </Pane>
                  <Pane title="Deployments" icon={Cpu}>
                    <Rows
                      heads={["Status", "Count"]}
                      numeric={[1]}
                      rows={Object.entries(o.deployments)}
                    />
                  </Pane>
                </div>
                <div className={stack}>
                  <Pane
                    title="Platform controls"
                    icon={SlidersHorizontal}
                    action={
                      <Link className={link} href="/admin/platform">
                        View controls →
                      </Link>
                    }
                  >
                    <Facts
                      rows={[
                        ["AI calls", switchState(o.budget.paused)],
                        ["New runs", switchState(o.runs_paused)],
                      ]}
                    />
                  </Pane>
                  <Budget b={o.budget} />
                  <Pane title="Service health" icon={Activity}>
                    <Facts
                      rows={[
                        [
                          "Run worker",
                          <StatusChip
                            key="worker"
                            label={o.worker_available ? "Available" : "Unavailable"}
                            warn={!o.worker_available}
                          />,
                        ],
                        [
                          "Sandbox",
                          <StatusChip
                            key="sandbox"
                            label={o.sandbox_available ? "Available" : "Unavailable"}
                            warn={!o.sandbox_available}
                          />,
                        ],
                        ["Queue depth", o.queue_depth],
                        ["Oldest queued run (UTC)", utc(o.oldest_queued_at)],
                        [
                          "Active users (7 / 30 days)",
                          o.users.active_7d + " / " + o.users.active_30d,
                        ],
                      ]}
                    />
                  </Pane>
                </div>
              </div>
            </>
          );
        }}
      </Data>
    </>
  );
}
function Switch({ kind, paused }: { kind: "ai" | "runs"; paused: boolean }) {
  const confirmation = (paused ? "resume " : "pause ") + kind;
  const name = kind === "ai" ? "AI" : "runs";
  return (
    <div className={group}>
      {switchState(paused)}
      <Action
        label={(paused ? "Resume " : "Pause ") + name}
        dangerous={!paused}
        target="All organisations"
        effect={
          paused
            ? "Allow " +
              (kind === "ai" ? "AI calls" : "new runs") +
              " again, subject to existing limits."
            : kind === "ai"
              ? "Block new AI calls and agent runs across the platform."
              : "Block new runs across the platform. Running jobs can finish."
        }
        confirmation={confirmation}
        execute={(reason, data) =>
          unwrap(
            api.PUT("/v1/admin/switches/{switch}", {
              params: { path: { switch: kind } },
              body: { paused: !paused, reason, confirmation: String(data.get("confirmation")) },
            }),
          )
        }
      />
    </div>
  );
}
export function Platform() {
  const { administrator } = useContext(Operator);
  const switches = useRead(["switches"], (signal) =>
    unwrap(api.GET("/v1/admin/switches", { signal })),
  );
  return (
    <>
      <Title>Platform controls</Title>
      <Pane title="Platform switches" icon={SlidersHorizontal}>
        <Data query={switches}>
          {(s) => (
            <Facts
              rows={[
                ["AI calls", <Switch key="ai" kind="ai" paused={s.ai_paused} />],
                ["New runs", <Switch key="runs" kind="runs" paused={s.runs_paused} />],
              ]}
            />
          )}
        </Data>
      </Pane>
      {administrator && (
        <>
          <Registration />
          <Pane title="Sessions" icon={Monitor}>
            <div className={group + " justify-between p-3"}>
              Sign out everyone except this session
              <Action
                label="Revoke all sessions"
                target="All accounts"
                dangerous
                confirmation="revoke all sessions"
                effect="Everyone, including other staff, will be signed out on all devices except your current session."
                execute={(reason, data) =>
                  unwrap(
                    api.POST("/v1/admin/sessions/revoke-all", {
                      body: { reason, confirmation: String(data.get("confirmation")) },
                    }),
                  )
                }
              />
            </div>
          </Pane>
        </>
      )}
    </>
  );
}
function Registration() {
  const query = useRead(["registration"], (signal) =>
    unwrap(api.GET("/v1/admin/registration", { signal })),
  );
  return (
    <Pane title="Registration" icon={MailPlus}>
      <Data query={query}>
        {(r) => (
          <div className={group + " justify-between p-3"}>
            Current mode · {r.mode}
            <Action
              label="Change mode"
              target="All new accounts"
              effect="Invitation mode requires a matching invitation. Closed registration also blocks sign-up with outstanding invitations."
              fields={
                <label>
                  Registration mode
                  <select className={select} name="mode" defaultValue={r.mode}>
                    <option value="open">Open</option>
                    <option value="invitation">Invitation only</option>
                    <option value="closed">Closed</option>
                  </select>
                </label>
              }
              execute={(reason, data) =>
                unwrap(
                  api.PUT("/v1/admin/registration", {
                    body: { reason, mode: data.get("mode") as Schemas["ModeChange"]["mode"] },
                  }),
                )
              }
            />
          </div>
        )}
      </Data>
    </Pane>
  );
}
export function Beta() {
  const { cursor, pager } = useCursor();
  const q = useRead(["invitations", cursor], (signal) =>
    unwrap(api.GET("/v1/admin/beta-invitations", { signal, params: { query: { cursor } } })),
  );
  return (
    <>
      <Title
        action={
          <Action
            label="Invite to beta"
            target="Beta registration"
            effect="Send a seven-day invitation and revoke earlier unused invitations to this address."
            fields={
              <label>
                Email address
                <Input name="email" type="email" required />
              </label>
            }
            execute={(reason, data) =>
              unwrap(
                api.POST("/v1/admin/beta-invitations", {
                  body: { reason, email: String(data.get("email")).trim() },
                }),
              )
            }
          />
        }
      >
        Beta invitations
      </Title>
      <Pane title="Invitations">
        <Data query={q}>
          {(p) => (
            <>
              <Rows
                heads={["Email", "Created (UTC)", "Expires (UTC)", "Status (UTC)", "Action"]}
                rows={p.items.map((i) => {
                  const state = i.used_at
                    ? "Used " + utc(i.used_at)
                    : i.revoked_at
                      ? "Revoked " + utc(i.revoked_at)
                      : Date.parse(i.expires_at) <= q.dataUpdatedAt
                        ? "Expired"
                        : "Pending";
                  return [
                    i.email,
                    utc(i.created_at),
                    utc(i.expires_at),
                    state,
                    state === "Pending" ? (
                      <Action
                        key={i.id}
                        dangerous
                        label="Revoke invitation"
                        target={i.email}
                        effect="This invitation link will stop working."
                        execute={(reason) =>
                          unwrap(
                            api.DELETE("/v1/admin/beta-invitations/{invitation_id}", {
                              params: { path: { invitation_id: i.id } },
                              body: { reason },
                            }),
                          )
                        }
                      />
                    ) : (
                      "—"
                    ),
                  ];
                })}
              />
              {pager(p.next_cursor)}
            </>
          )}
        </Data>
      </Pane>
    </>
  );
}

type Dimension = "day" | "organization_id" | "provider" | "model";
export function aggregate(items: Schemas["Spending"][], by: Dimension) {
  const totals = new Map<string, { spent: number; reserved: number }>();
  for (const item of items) {
    const name = item[by];
    const row = totals.get(name) ?? { spent: 0, reserved: 0 };
    row.spent += item.spent_usd;
    row.reserved += item.reserved_usd;
    totals.set(name, row);
  }
  return [...totals].sort(([a], [b]) => a.localeCompare(b));
}
function UsageChart({
  by,
  name,
  items,
}: {
  by: Dimension;
  name: string;
  items: Schemas["Spending"][];
}) {
  const rows = aggregate(items, by);
  const max = rows.reduce((m, [, v]) => Math.max(m, v.spent + v.reserved), 0);
  return (
    <Pane title={"By " + name}>
      <Rows
        heads={[name, "Total", "Settled (USD)", "Reserved (USD)"]}
        numeric={[2, 3]}
        rows={rows.map(([id, v]) => [
          <span key={id} className="wrap-anywhere">
            {id}
          </span>,
          <Bar key="bar" value={v.spent + v.reserved} max={max} />,
          usd(v.spent),
          usd(v.reserved),
        ])}
        empty="No spending in this period."
      />
    </Pane>
  );
}
export function Usage() {
  return (
    <>
      <Title>Usage and cost</Title>
      <FilterBar
        fields={[
          ["month", "Month (UTC)", "month"],
          ["organization_id", "Organisation ID"],
        ]}
      >
        {(f) => <Report filters={f} />}
      </FilterBar>
    </>
  );
}
function Report({ filters: f }: { filters: Filters }) {
  const q = useRead(["usage", f], (signal) =>
    unwrap(
      api.GET("/v1/admin/usage", {
        signal,
        params: {
          query: {
            organization_id: f.organization_id,
            month: f.month ? f.month + "-01" : undefined,
          },
        },
      }),
    ),
  );
  return (
    <Data query={q}>
      {(p) => (
        <>
          <Budget b={p.budget} edit />
          <p className={muted}>
            {f.month ?? "Current month"} · UTC · Bars show settled plus reserved USD relative to the
            largest total in each table.
          </p>
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <UsageChart items={p.items} by="day" name="day" />
            <UsageChart items={p.items} by="organization_id" name="organisation" />
            <UsageChart items={p.items} by="provider" name="provider" />
            <UsageChart items={p.items} by="model" name="model" />
          </div>
        </>
      )}
    </Data>
  );
}
