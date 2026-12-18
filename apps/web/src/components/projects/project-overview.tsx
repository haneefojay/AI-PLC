"use client";

import type { Project } from "@aiplc/ts-contracts";
import { useQuery } from "@tanstack/react-query";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  FileQuestionIcon,
  PencilIcon,
  TextIcon,
} from "lucide-react";
import Link from "next/link";
import { use, useState, type FormEvent } from "react";

import { EmptyState } from "@/components/domain/empty-state";
import { ErrorState } from "@/components/domain/error-state";
import { StatusBadge } from "@/components/domain/status-badge";
import { FormAlert } from "@/components/forms/form-kit";
import { useMe } from "@/components/session/session";
import { AppShell } from "@/components/shell/app-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isApiError } from "@/lib/api/errors";
import { projectQuery } from "@/lib/api/projects";
import { formatDate, formatDateTime, relativeTime, useNowMinute } from "@/lib/time";
import { useOnlineStatus } from "@/lib/use-online-status";

import { DescriptionField } from "./create-project-dialog";
import { useArchiveProject, useRestoreProject, useUpdateProject } from "./project-mutations";
import { RenameInput } from "./projects-screen";

export function ProjectOverviewRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ProjectOverview projectId={id} />;
}

/** Tenancy answers 404 for anything outside the active organisation (organizations.md §2). */
function isNotFound(error: unknown): boolean {
  // A malformed id is refused by validation before the lookup; to the user it is the same.
  return isApiError(error) && (error.code === "not_found" || error.code === "validation_error");
}

/**
 * `/projects/[id]` (design spec §12.7): the project's shell until the workspace arrives in F4.
 */
export function ProjectOverview({ projectId }: { projectId: string }) {
  const query = useQuery(projectQuery(projectId));
  const project = query.data;

  const breadcrumb = (
    <>
      <Link href="/projects" className="text-fg-muted underline-offset-2 hover:underline">
        Projects
      </Link>
      <span aria-hidden="true" className="text-fg-muted">
        /
      </span>
      <span aria-current="page" className="truncate text-fg">
        {project?.name ?? (query.isError ? "Not found" : "…")}
      </span>
    </>
  );

  let body;
  if (query.isPending) {
    body = (
      <div className="flex flex-col gap-2 p-4" aria-busy="true" aria-label="Loading the project">
        <Skeleton className="h-5 w-72" />
        <Skeleton className="h-3 w-96" />
        <Skeleton className="h-3 w-56" />
      </div>
    );
  } else if (query.isError && isNotFound(query.error)) {
    body = <ProjectNotFound />;
  } else if (query.isError && !project) {
    body = (
      <div className="p-4">
        <ErrorState
          title="Could not load the project"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  } else {
    body = <ProjectDetail project={project!} />;
  }

  return (
    <AppShell breadcrumb={breadcrumb}>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">{body}</div>
    </AppShell>
  );
}

export function ProjectNotFound() {
  return (
    <EmptyState
      icon={FileQuestionIcon}
      title="Project not found"
      titleAs="h1"
      description="It does not exist, or it belongs to an organisation you are not working in. If it is in another of your organisations, switch to it first."
      action={
        <Button variant="outline" asChild>
          <Link href="/projects">Back to projects</Link>
        </Button>
      }
    />
  );
}

function ProjectDetail({ project }: { project: Project }) {
  const me = useMe().data;
  const now = useNowMinute();
  const online = useOnlineStatus();
  const archived = project.archived_at !== null;
  const [editing, setEditing] = useState<"name" | "description" | null>(null);
  const update = useUpdateProject();
  const archive = useArchiveProject();
  const restore = useRestoreProject();
  const byYou = me && project.created_by_user_id === me.user.id;

  return (
    <>
      <section aria-labelledby="project-title" className="flex flex-col gap-2 bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {editing === "name" ? (
            <RenameInput
              initial={project.name}
              onCancel={() => setEditing(null)}
              onSave={(name) => {
                setEditing(null);
                if (name !== project.name) update.mutate({ id: project.id, name });
              }}
            />
          ) : (
            <h1 id="project-title" className="text-headline-lg">
              {project.name}
            </h1>
          )}
          {archived ? <StatusBadge tone="warning" icon={ArchiveIcon} label="Archived" /> : null}
        </div>
        {editing === "description" ? (
          <DescriptionEditor
            initial={project.description ?? ""}
            onCancel={() => setEditing(null)}
            onSave={(description) => {
              setEditing(null);
              update.mutate({ id: project.id, description: description.trim() || null });
            }}
          />
        ) : project.description ? (
          <p className="max-w-3xl text-body-md whitespace-pre-line">{project.description}</p>
        ) : (
          <p className="text-body-md text-fg-muted">No description.</p>
        )}
        <p className="text-body-sm text-fg-muted">
          Created{" "}
          <time dateTime={project.created_at} title={formatDateTime(project.created_at)}>
            {formatDate(project.created_at)}
          </time>
          {byYou ? " by you" : ""} · Updated{" "}
          <time dateTime={project.updated_at} title={formatDateTime(project.updated_at)}>
            {relativeTime(project.updated_at, now)}
          </time>
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {archived ? (
            <Button
              variant="outline"
              size="sm"
              disabled={!online || restore.isPending}
              onClick={() => restore.mutate(project)}
            >
              <ArchiveRestoreIcon aria-hidden="true" />
              Restore
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={!online || editing !== null}
                onClick={() => setEditing("name")}
              >
                <PencilIcon aria-hidden="true" />
                Rename
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!online || editing !== null}
                onClick={() => setEditing("description")}
              >
                <TextIcon aria-hidden="true" />
                Edit description
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!online || archive.isPending}
                onClick={() => archive.mutate(project)}
              >
                <ArchiveIcon aria-hidden="true" />
                Archive
              </Button>
            </>
          )}
        </div>
        {archived ? (
          <FormAlert tone="warning" className="max-w-3xl">
            Archived projects are read-only. Restore it to edit.
          </FormAlert>
        ) : null}
      </section>
      <section
        aria-labelledby="next-title"
        className="m-4 max-w-3xl rounded border border-border bg-panel"
      >
        <h2 id="next-title" className="border-b border-border px-4 py-2 text-title-sm">
          What happens here
        </h2>
        <div className="flex flex-col gap-2 px-4 py-3 text-body-md">
          <p>
            This project becomes the workspace for one process. You describe the process, confirm
            the I/O spec the program is checked against, then a Structured Text program is generated
            and verified against a simulated plant with faults injected.
          </p>
          <p className="text-fg-muted">
            Writing and verifying programs here arrives with the run workspace. Until then, try
            Structured Text in the{" "}
            <Link href="/playground" className="text-primary underline-offset-2 hover:underline">
              playground
            </Link>{" "}
            and study the{" "}
            <Link href="/plants" className="text-primary underline-offset-2 hover:underline">
              reference plants
            </Link>
            .
          </p>
        </div>
      </section>
    </>
  );
}

function DescriptionEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (description: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave(value);
  };
  return (
    <form onSubmit={submit} className="flex max-w-3xl flex-col gap-2">
      <DescriptionField value={value} onChange={setValue} autoFocus />
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm">
          Save description
        </Button>
      </div>
    </form>
  );
}
