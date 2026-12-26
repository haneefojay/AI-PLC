"use client";

import type {
  AppliedSafetyRule,
  AssertionSpec,
  PlantDetail,
  ProgramVersionSummary,
} from "@aiplc/ts-contracts";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  FileCode2Icon,
  ListChecksIcon,
  LockIcon,
  PlugIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

import { ErrorState } from "@/components/domain/error-state";
import { ScriptedLabel } from "@/components/domain/scripted-label";
import { TagChip } from "@/components/domain/tag-chip";
import { Button } from "@/components/ui/button";
import { WorkspacePaneToggle } from "@/components/shell/workspace-layout";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime, relativeTime, useNowMinute } from "@/lib/time";
import { cn } from "@/lib/utils";

import { resultWords, type AssertionResults } from "./assertion-results";
import { ResultMark } from "./result-mark";
import { shortSha } from "./outcome";

export interface ProgramPaneProps {
  versions: {
    items: readonly ProgramVersionSummary[];
    pending: boolean;
    error: unknown;
    hasMore: boolean;
    loadingMore: boolean;
    onLoadMore: () => void;
    onRetry: () => void;
  };
  /** The version shown in the centre (read-only view or the run's program). */
  openVersionId: string | null;
  /** The version the draft started from. */
  draftBaseId: string | null;
  onSelectVersion: (version: ProgramVersionSummary) => void;
  /** The spec's groups, above the programs (design spec §14.3). */
  spec?: ReactNode;
  /** The chosen plant: undefined while it loads, null when none is chosen. */
  plant: PlantDetail | null | undefined;
  /** Why there is no plant to show, in place of its I/O and assertions. */
  noPlantView?: string | null;
  plantError?: unknown;
  /** Results of the run on screen, or null when there is none. */
  results: AssertionResults | null;
  /** A run is in progress: unjudged rows are "Pending", not "Not run". */
  live: boolean;
  scenariosTotal: number;
  onSelectAssertion: (id: string) => void;
  /** Values at the trace cursor, for energised outputs; faulted tags in the shown scenario. */
  valueAt?: (tag: string) => boolean | number | undefined;
  faulted?: ReadonlySet<string>;
}

/** The left pane in F4 (design spec §13.3): programs, the plant's I/O, assertions. */
export function ProgramPane(props: ProgramPaneProps) {
  const { plant } = props;
  const def = plant?.definition;
  const assertionCount = def ? def.assertions.length + plant.safety_rules.length : null;
  return (
    <section aria-labelledby="program-pane-title" className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-8 shrink-0 items-center border-b border-border px-3">
        <h2 id="program-pane-title" className="text-title-sm">
          Program
        </h2>
        <div className="ml-auto flex">
          <WorkspacePaneToggle pane="left" />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {props.spec}
        <Group title="Programs" icon={FileCode2Icon} count={props.versions.items.length || null}>
          <Versions {...props} />
        </Group>
        {props.noPlantView ? (
          <p className="px-3 py-2 text-body-sm text-fg-muted">{props.noPlantView}</p>
        ) : (
          <>
            <Group
              title={def && !def.components.length ? "I/O" : "Plant I/O"}
              icon={PlugIcon}
              count={def ? def.io.length : null}
            >
              <PlantIo {...props} />
            </Group>
            <Group title="Assertions" icon={ListChecksIcon} count={assertionCount}>
              <Assertions {...props} />
            </Group>
          </>
        )}
      </div>
      {def ? (
        <p className="shrink-0 border-t border-border px-3 py-1.5 text-body-sm text-fg-muted">
          {def.version === 2
            ? "Composed plant · level 2"
            : def.components.length
              ? `Plant: ${def.name} · reference plant (level 3)`
              : "No plant: scripted inputs only (level 1)"}
        </p>
      ) : null}
    </section>
  );
}

export function Group({
  title,
  icon: Icon,
  count,
  children,
}: {
  title: string;
  icon: LucideIcon;
  count: number | null;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <div className="border-b border-border">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex h-8 w-full items-center gap-1.5 px-2 text-left text-label-md text-fg hover:bg-sunken focus-visible:-outline-offset-2"
        >
          {open ? (
            <ChevronDownIcon aria-hidden="true" className="size-3.5 text-fg-muted" />
          ) : (
            <ChevronRightIcon aria-hidden="true" className="size-3.5 text-fg-muted" />
          )}
          <Icon aria-hidden="true" className="size-3.5 text-fg-muted" />
          {title}
          {count !== null ? (
            <span className="ml-auto rounded-xs bg-sunken px-1 font-mono text-code-sm text-fg-muted">
              {count}
            </span>
          ) : null}
        </button>
      </h3>
      <div id={id} hidden={!open} className="pb-2">
        {children}
      </div>
    </div>
  );
}

/** Arrow keys move between a list's items, so the list is one tab stop (design spec §13.3). */
function rovingKeys(event: KeyboardEvent<HTMLElement>) {
  if (
    event.key !== "ArrowDown" &&
    event.key !== "ArrowUp" &&
    event.key !== "Home" &&
    event.key !== "End"
  ) {
    return;
  }
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-roving]"));
  if (!items.length) return;
  const at = items.indexOf(document.activeElement as HTMLElement);
  let next = at;
  if (event.key === "ArrowDown") next = Math.min(items.length - 1, at + 1);
  if (event.key === "ArrowUp") next = Math.max(0, at - 1);
  if (event.key === "Home") next = 0;
  if (event.key === "End") next = items.length - 1;
  event.preventDefault();
  items.forEach((item, i) => item.setAttribute("tabindex", i === next ? "0" : "-1"));
  items[next]?.focus();
}

function Versions({ versions, openVersionId, draftBaseId, onSelectVersion }: ProgramPaneProps) {
  const now = useNowMinute();
  if (versions.pending) {
    return (
      <div className="flex flex-col gap-1.5 px-3" aria-busy="true" aria-label="Loading versions">
        <Skeleton className="h-7 w-full" />
        <Skeleton className="h-7 w-full" />
      </div>
    );
  }
  if (versions.error && !versions.items.length) {
    return (
      <ErrorState
        title="Could not load the versions"
        error={versions.error}
        onRetry={versions.onRetry}
        className="px-3"
      />
    );
  }
  if (!versions.items.length) {
    return (
      <p className="px-3 text-body-sm text-fg-muted">
        No versions yet. Save or run your program to create v1.
      </p>
    );
  }
  return (
    <>
      <ul aria-label="Program versions" className="flex flex-col" onKeyDown={rovingKeys}>
        {versions.items.map((v, i) => (
          <li key={v.id}>
            <button
              type="button"
              data-roving
              tabIndex={i === 0 ? 0 : -1}
              aria-current={v.id === openVersionId ? "true" : undefined}
              onClick={() => onSelectVersion(v)}
              className={cn(
                "flex w-full flex-col items-start gap-0.5 px-3 py-1 text-left hover:bg-sunken focus-visible:-outline-offset-2",
                v.id === openVersionId && "bg-sunken",
              )}
            >
              <span className="flex w-full items-center gap-2 text-body-md">
                <span className="font-mono text-code-md font-semibold">v{v.version}</span>
                <span className={cn("min-w-0 truncate", !v.label && "text-fg-muted")}>
                  {v.label ?? "No label"}
                </span>
                {v.id === openVersionId ? (
                  <span className="ml-auto shrink-0 text-label-sm text-fg-muted">open</span>
                ) : v.id === draftBaseId ? (
                  <span className="ml-auto shrink-0 text-label-sm text-fg-muted">
                    draft from v{v.version}
                  </span>
                ) : null}
              </span>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm whitespace-nowrap text-fg-muted">
                <time dateTime={v.created_at} title={formatDateTime(v.created_at)}>
                  {relativeTime(v.created_at, now)}
                </time>
                <span className="font-mono text-code-sm" title={v.sha256}>
                  {shortSha(v.sha256)}
                </span>
                <ScriptedLabel scripted={v.scripted} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {versions.hasMore ? (
        <div className="px-3 pt-1">
          <Button
            variant="outline"
            size="xs"
            onClick={versions.onLoadMore}
            disabled={versions.loadingMore}
          >
            {versions.loadingMore ? "Loading…" : "Load more"}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function PlantIo({ plant, plantError, valueAt, faulted }: ProgramPaneProps) {
  if (plant === null) {
    return (
      <p className="px-3 text-body-sm text-fg-muted">
        Choose a plant in the run bar to see its I/O.
      </p>
    );
  }
  if (plant === undefined) {
    if (plantError) {
      return <ErrorState title="Could not load the plant" error={plantError} className="px-3" />;
    }
    return (
      <div className="flex flex-col gap-1.5 px-3" aria-busy="true" aria-label="Loading the plant">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-5 w-36" />
      </div>
    );
  }
  const io = plant.definition.io;
  const groups: [string, typeof io][] = [
    ["Inputs", io.filter((p) => p.direction === "input" && p.type === "BOOL")],
    ["Outputs", io.filter((p) => p.direction === "output" && p.type === "BOOL")],
    ["Analog", io.filter((p) => p.type !== "BOOL")],
  ];
  return (
    <div className="flex flex-col gap-2 px-3">
      {groups
        .filter(([, points]) => points.length)
        .map(([name, points]) => (
          <div key={name}>
            <h4 className="pb-1 text-label-sm text-fg-muted">{name}</h4>
            <ul className="flex flex-col gap-1">
              {points.map((p) => {
                const value = valueAt?.(p.tag);
                const on = p.direction === "output" && p.type === "BOOL" && Boolean(value);
                const fault = faulted?.has(p.tag) ?? false;
                return (
                  <li key={p.tag} className="flex items-center gap-2" title={p.description}>
                    <TagChip tag={p.tag} address={p.iec_location} energised={on} />
                    {fault ? (
                      <span className="flex items-center gap-1 text-label-sm text-warning-text">
                        <TriangleAlertIcon aria-hidden="true" className="size-3" />
                        fault
                      </span>
                    ) : on ? (
                      <span className="text-label-sm text-fg-muted">on</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
    </div>
  );
}

function Assertions({ plant, results, live, scenariosTotal, onSelectAssertion }: ProgramPaneProps) {
  if (!plant) {
    return plant === null ? (
      <p className="px-3 text-body-sm text-fg-muted">
        Choose a plant in the run bar to see its assertions.
      </p>
    ) : null;
  }
  const rows: { id: string; text: string; fixed: boolean }[] = [
    ...plant.definition.assertions.map((a: AssertionSpec) => ({
      id: a.id,
      text: a.text,
      fixed: false,
    })),
    ...plant.safety_rules.map((r: AppliedSafetyRule) => ({ id: r.id, text: r.text, fixed: true })),
  ];
  return (
    <ul aria-label="Assertions" className="flex flex-col" onKeyDown={rovingKeys}>
      {rows.map((row, i) => {
        const result = results
          ? resultWords(results.get(row.id), scenariosTotal, live)
          : { status: "not_run" as const, words: "Not run" };
        return (
          <li key={row.id}>
            <button
              type="button"
              data-roving
              tabIndex={i === 0 ? 0 : -1}
              onClick={() => onSelectAssertion(row.id)}
              className="flex w-full flex-col items-start gap-0.5 px-3 py-1 text-left hover:bg-sunken focus-visible:-outline-offset-2"
            >
              <span className="flex w-full items-center gap-1.5">
                <span className="font-mono text-code-md font-semibold">{row.id}</span>
                {row.fixed ? (
                  <span className="flex items-center gap-1 text-label-sm text-fg-muted">
                    <LockIcon aria-hidden="true" className="size-3" />
                    Safety rule: fixed
                  </span>
                ) : null}
                <ResultMark {...result} className="ml-auto text-label-sm" />
              </span>
              <span className="line-clamp-2 text-body-sm text-fg-muted">{row.text}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
