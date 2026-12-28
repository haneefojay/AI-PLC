"use client";

import { ProjectTour } from "./project-tour";
import type { Project, ProjectPage, ProjectStatus } from "@aiplc/ts-contracts";
import {
  useInfiniteQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from "@tanstack/react-query";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  FolderPlusIcon,
  MoreHorizontalIcon,
  PencilIcon,
  SearchIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { EmptyState } from "@/components/domain/empty-state";
import { ErrorState } from "@/components/domain/error-state";
import { useMe } from "@/components/session/session";
import { AppShell } from "@/components/shell/app-shell";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { projectListQuery } from "@/lib/api/projects";
import { formatDate, formatDateTime, relativeTime, useNowMinute } from "@/lib/time";
import { useOnlineStatus } from "@/lib/use-online-status";
import { cn } from "@/lib/utils";

import { CreateProjectDialog, NAME_MAX } from "./create-project-dialog";
import { useArchiveProject, useRestoreProject, useUpdateProject } from "./project-mutations";

const SEARCH_DEBOUNCE_MS = 250;

/** `/projects` (design spec §12.6): the active organisation's projects as a table. */
export function ProjectsScreen() {
  const me = useMe().data;
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const status: ProjectStatus = params.get("status") === "archived" ? "archived" : "active";
  const q = params.get("q") ?? "";
  const [search, setSearch] = useState(q);
  const [creating, setCreating] = useState(false);
  const online = useOnlineStatus();
  const searchRef = useRef<HTMLInputElement>(null);

  const setParams = (next: { status?: ProjectStatus; q?: string }) => {
    const sp = new URLSearchParams(params.toString());
    const nextStatus = next.status ?? status;
    const nextQ = (next.q ?? q).trim();
    if (nextStatus === "archived") sp.set("status", "archived");
    else sp.delete("status");
    if (nextQ) sp.set("q", nextQ);
    else sp.delete("q");
    const query = sp.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  // Debounce typing into the URL (and the query key).
  useEffect(() => {
    if (search.trim() === q.trim()) return;
    const id = setTimeout(() => setParams({ q: search }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // "/" focuses the filter when the user is not typing somewhere else (design spec §12.11).
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const activeOrg = me?.memberships.find((m) => m.organization.id === me.active_organization_id);
  const query = useInfiniteQuery({
    ...projectListQuery(me?.active_organization_id ?? null, { status, q }),
    enabled: Boolean(me),
  });

  return (
    <AppShell
      breadcrumb={
        <span aria-current="page" className="text-fg">
          Projects
        </span>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <div className="shrink-0 bg-panel px-4 pt-3 pb-2.5">
          <h1 className="text-headline-md">Projects</h1>
          <p className="text-body-sm text-fg-muted">
            {activeOrg ? (
              <>
                Projects in <strong className="font-semibold">{activeOrg.organization.name}</strong>
                .{" "}
              </>
            ) : null}
            Each holds a process description, its I/O spec, its programs and their runs.
          </p>
        </div>
        <ProjectTour />
        <div
          role="toolbar"
          aria-label="Projects"
          className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border bg-panel px-4 py-2"
        >
          <form
            role="search"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              setParams({ q: search });
            }}
            className="relative w-72"
          >
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-2 left-2 size-4 text-fg-muted"
            />
            <Input
              ref={searchRef}
              type="search"
              aria-label="Filter projects by name"
              placeholder="Filter by name"
              maxLength={120}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </form>
          <StatusSwitch value={status} onChange={(next) => setParams({ status: next })} />
          <div className="ml-auto">
            <Button
              onClick={() => setCreating(true)}
              disabled={!online}
              title={online ? undefined : "You are offline"}
            >
              <FolderPlusIcon aria-hidden="true" />
              New project
            </Button>
          </div>
        </div>
        <div className="border-t border-border bg-panel">
          <ProjectsBody
            query={query}
            loading={!me || query.isPending}
            status={status}
            q={q}
            online={online}
            onCreate={() => setCreating(true)}
            onClearFilter={() => {
              setSearch("");
              setParams({ q: "" });
            }}
          />
        </div>
      </div>
      <CreateProjectDialog open={creating} onOpenChange={setCreating} />
    </AppShell>
  );
}

function StatusSwitch({
  value,
  onChange,
}: {
  value: ProjectStatus;
  onChange: (value: ProjectStatus) => void;
}) {
  const options: { value: ProjectStatus; label: string }[] = [
    { value: "active", label: "Active" },
    { value: "archived", label: "Archived" },
  ];
  return (
    <div
      role="group"
      aria-label="Show"
      className="inline-flex rounded-sm border border-border-strong"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-8 px-3 text-label-md transition-colors first:rounded-l-sm last:rounded-r-sm",
            value === option.value ? "bg-sunken text-fg" : "text-fg-muted hover:bg-sunken",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

type ListQuery = UseInfiniteQueryResult<InfiniteData<ProjectPage, unknown>, Error>;

function ProjectsBody({
  query,
  loading,
  status,
  q,
  online,
  onCreate,
  onClearFilter,
}: {
  query: ListQuery;
  loading: boolean;
  status: ProjectStatus;
  q: string;
  online: boolean;
  onCreate: () => void;
  onClearFilter: () => void;
}) {
  if (loading) return <ProjectsTable loading />;
  if (query.isError && !query.data) {
    return (
      <div className="p-4">
        <ErrorState
          title="Could not load the projects"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  }
  const projects = query.data?.pages.flatMap((page) => page.items) ?? [];
  if (projects.length === 0) {
    if (q.trim()) {
      return (
        <EmptyState
          icon={SearchIcon}
          title={`No projects match “${q.trim()}”.`}
          action={
            <Button variant="outline" size="sm" onClick={onClearFilter}>
              Clear filter
            </Button>
          }
        />
      );
    }
    if (status === "archived") {
      return (
        <EmptyState
          icon={ArchiveIcon}
          title="No archived projects."
          description="Archiving hides a project from the main list and makes it read-only. Nothing is deleted."
        />
      );
    }
    return (
      <EmptyState
        icon={FolderPlusIcon}
        title="No projects yet"
        description="A project holds one process: its description, its confirmed I/O spec, its programs and their verification runs."
        action={
          <Button onClick={onCreate} disabled={!online}>
            New project
          </Button>
        }
      />
    );
  }
  return (
    <>
      <ProjectsTable>
        {projects.map((project) => (
          <ProjectRow key={project.id} project={project} online={online} />
        ))}
      </ProjectsTable>
      {query.hasNextPage ? (
        <div className="border-t border-border p-2">
          <Button
            variant="outline"
            size="sm"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? "Loading" : "Load more"}
          </Button>
        </div>
      ) : null}
      {query.isError && query.data ? (
        <div className="p-3">
          <ErrorState
            title="Could not refresh the projects"
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        </div>
      ) : null}
    </>
  );
}

function ProjectsTable({ loading, children }: { loading?: boolean; children?: ReactNode }) {
  return (
    <Table aria-busy={loading || undefined} aria-label="Projects">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Project</TableHead>
          <TableHead className="w-40 text-right">Updated</TableHead>
          <TableHead className="w-32">Created</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading
          ? [0, 1, 2, 3, 4].map((i) => (
              <TableRow key={i} data-testid="projects-skeleton" className="hover:bg-transparent">
                {["w-72", "ml-auto w-20", "w-24", "w-6"].map((w) => (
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

function ProjectRow({ project, online }: { project: Project; online: boolean }) {
  const [renaming, setRenaming] = useState(false);
  const now = useNowMinute();
  const archived = project.archived_at !== null;
  const update = useUpdateProject();
  const archive = useArchiveProject();
  const restore = useRestoreProject();
  return (
    <TableRow data-project={project.id} className="align-top">
      <TableCell className="max-w-0 py-2">
        {renaming ? (
          <RenameInput
            initial={project.name}
            onCancel={() => setRenaming(false)}
            onSave={(name) => {
              setRenaming(false);
              if (name !== project.name) update.mutate({ id: project.id, name });
            }}
          />
        ) : (
          <Link
            href={`/projects/${project.id}`}
            className="text-title-sm text-fg underline-offset-2 hover:underline"
          >
            {project.name}
          </Link>
        )}
        {project.description ? (
          <p className="truncate text-body-sm text-fg-muted" title={project.description}>
            {project.description}
          </p>
        ) : null}
      </TableCell>
      <TableCell className="py-2 text-right text-body-sm tabular-nums">
        <time dateTime={project.updated_at} title={formatDateTime(project.updated_at)}>
          {relativeTime(project.updated_at, now)}
        </time>
      </TableCell>
      <TableCell className="py-2 text-body-sm tabular-nums">
        <time dateTime={project.created_at}>{formatDate(project.created_at)}</time>
      </TableCell>
      <TableCell className="py-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`More actions for ${project.name}`}
              disabled={!online}
            >
              <MoreHorizontalIcon aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {archived ? (
              <DropdownMenuItem onSelect={() => restore.mutate(project)}>
                <ArchiveRestoreIcon aria-hidden="true" />
                Restore
              </DropdownMenuItem>
            ) : (
              <>
                <DropdownMenuItem onSelect={() => setRenaming(true)}>
                  <PencilIcon aria-hidden="true" />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => archive.mutate(project)}>
                  <ArchiveIcon aria-hidden="true" />
                  Archive
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
}

/** Inline rename: Enter saves, Esc cancels (design spec §12.6). */
export function RenameInput({
  initial,
  onSave,
  onCancel,
  label = "Project name",
}: {
  initial: string;
  onSave: (name: string) => void;
  onCancel: () => void;
  label?: string;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const save = () => {
    if (done.current) return;
    done.current = true;
    const name = value.trim();
    if (name) onSave(name);
    else onCancel();
  };
  return (
    <Input
      aria-label={label}
      autoFocus
      maxLength={NAME_MAX}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={save}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
          e.preventDefault();
          save();
        } else if (e.key === "Escape") {
          e.preventDefault();
          done.current = true;
          onCancel();
        }
      }}
      className="h-7 max-w-md"
    />
  );
}
