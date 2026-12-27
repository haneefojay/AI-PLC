import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { CircleCheck, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useRetryAfter } from "@/components/forms/use-countdown";
import { isApiError } from "@/lib/api/errors";
import { meKey } from "@/lib/api/auth";
import { useOnlineStatus } from "@/lib/use-online-status";

export const Operator = createContext({
  administrator: false,
  staffIds: new Set<string>(),
  canWrite: false,
  scope: "",
  requestProof: (_required: boolean) => {},
});
export const stack = "grid min-w-0 content-start gap-4";
export const grid = "grid items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(312px,1fr)]";
export const group = "flex flex-wrap items-center gap-2";
export const muted = "text-body-sm text-fg-muted";
export const link =
  "inline-flex min-h-6 items-center font-semibold text-primary underline underline-offset-2";
export const select =
  "block w-full rounded-sm border border-border-strong bg-panel px-2 h-8 text-body-md";
export const usd = (v: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 6,
  }).format(v);
export function utc(value?: string | null) {
  return value ? new Date(value).toISOString().slice(0, 19).replace("T", " ") : "—";
}
export function useRead<T>(
  key: readonly unknown[],
  load: (signal: AbortSignal) => Promise<T>,
  interval?: number,
) {
  const { scope, requestProof } = useContext(Operator);
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ["admin", scope, ...key],
    queryFn: ({ signal }) => load(signal),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: (q) => (q.state.error ? false : (interval ?? false)),
    refetchIntervalInBackground: false,
  });
  useEffect(() => {
    const e = query.error;
    if (isApiError(e) && e.code === "mfa_required") requestProof(true);
    else if (isApiError(e) && (e.status === 404 || e.status === 403))
      void cache.invalidateQueries({ queryKey: meKey });
  }, [cache, query.error, requestProof]);
  return query;
}
export function message(e: unknown) {
  if (!isApiError(e)) return "Request failed. Check your connection and try again.";
  if (e.status === 404) return "This record was not found.";
  if (e.status === 409) return "The state changed. Refresh before trying again.";
  if (e.code === "forbidden") return "Access denied. Check your role and network.";
  if (e.code === "invalid_credentials") return "That code was not accepted. Try again.";
  if (e.code === "validation_error") return "Check the values and try again.";
  return e.message;
}
export function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  const wait = useRetryAfter(error);
  return (
    <div role="alert" className={group + " p-4"}>
      <TriangleAlert size={16} />
      {message(error)}
      <Button variant="outline" disabled={!!wait} onClick={retry}>
        {wait ? "Retry in " + wait + " s" : "Retry"}
      </Button>
    </div>
  );
}
export function Data<T>({
  query: q,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  const online = useOnlineStatus();
  if (q.error) return <Failure error={q.error} retry={() => void q.refetch()} />;
  if (q.data === undefined)
    return !online || q.isPaused ? (
      <p role="status" className="p-4">
        Disconnected. Reconnect to load data.
      </p>
    ) : (
      <div role="status" className="p-3">
        <span className="sr-only">Loading…</span>
        <Skeleton className="h-16" />
      </div>
    );
  return (
    <>
      {!online && (
        <p className="bg-warning-surface p-2 text-warning-text" role="status">
          Disconnected · Last updated {utc(new Date(q.dataUpdatedAt).toISOString())} UTC
        </p>
      )}
      {children(q.data)}
    </>
  );
}
export function Pane({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon?: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded border bg-panel">
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5">
        <h2 className="flex items-center gap-2 text-headline-md">
          {Icon && <Icon size={16} aria-hidden />}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Title({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className={group + " justify-between"}>
      <h1 className="text-headline-lg wrap-anywhere">{children}</h1>
      {action}
    </div>
  );
}
export function StatusChip({ label, warn = false }: { label: string; warn?: boolean }) {
  const Icon = warn ? TriangleAlert : CircleCheck;
  return (
    <span
      className={
        "inline-flex items-center gap-1 rounded-sm px-2 py-1 text-label-md " +
        (warn ? "bg-warning-surface text-warning-text" : "bg-sunken")
      }
    >
      <Icon size={14} aria-hidden />
      {label}
    </span>
  );
}
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y">
      {rows.map(([k, v]) => (
        <div
          key={k}
          className="flex min-h-10 flex-wrap items-center justify-between gap-2 px-3 py-2"
        >
          <dt className={muted}>{k}</dt>
          <dd className="min-w-0 text-right wrap-anywhere">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Rows({
  heads,
  rows,
  empty = "No records found.",
  numeric = [],
}: {
  heads: string[];
  rows: ReactNode[][];
  empty?: string;
  numeric?: number[];
}) {
  if (!rows.length) return <p className="p-4 text-fg-muted">{empty}</p>;
  return (
    <div tabIndex={0} role="region" aria-label={heads.join(", ")} className="overflow-x-auto">
      <table className="w-full text-left">
        <thead className="bg-sunken text-label-md text-fg-muted">
          <tr>
            {heads.map((h, i) => (
              <th
                key={h}
                scope="col"
                className={
                  "px-3 py-2 whitespace-nowrap " + (numeric.includes(i) ? "text-right" : "")
                }
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((cells, i) => (
            <tr key={i} className="hover:bg-sunken/60">
              {cells.map((cell, j) => (
                <td
                  key={heads[j]}
                  className={
                    "px-3 py-2 " + (numeric.includes(j) ? "text-right font-mono tabular-nums" : "")
                  }
                >
                  {cell ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function useCursor() {
  const [history, set] = useState<string[]>([]);
  return {
    cursor: history.at(-1),
    pager: (next: string | null) =>
      history.length || next ? (
        <div className={group + " justify-end border-t p-2"}>
          <Button
            variant="outline"
            disabled={!history.length}
            onClick={() => set(history.slice(0, -1))}
          >
            Previous
          </Button>
          <span>Page {history.length + 1}</span>
          <Button
            variant="outline"
            disabled={!next}
            onClick={() => next && set([...history, next])}
          >
            Next
          </Button>
        </div>
      ) : null,
  };
}
export type Filters = Record<string, string>;
type Field = [name: string, label: string, options?: string[] | "month" | "datetime-local"];
export function FilterBar({
  fields,
  children,
}: {
  fields: Field[];
  children: (values: Filters) => ReactNode;
}) {
  const [values, set] = useState<Filters>({});
  return (
    <>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const filters: Filters = {};
          for (const [k, v] of new FormData(e.currentTarget))
            if (String(v).trim()) filters[k] = String(v).trim();
          set(filters);
        }}
      >
        {fields.map(([name, label, opts]) => (
          <label className="grid gap-1 text-label-md" key={name}>
            {label}
            {Array.isArray(opts) ? (
              <select name={name} className={select}>
                <option value="">All</option>
                {opts.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : (
              <Input name={name} type={opts || "text"} maxLength={200} />
            )}
          </label>
        ))}
        <Button type="submit">Apply filters</Button>
        <Button variant="outline" type="reset" onClick={() => set({})}>
          Clear
        </Button>
      </form>
      <div className={stack} key={JSON.stringify(values)}>
        {children(values)}
      </div>
    </>
  );
}
