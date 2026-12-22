"use client";

import type { Project } from "@aiplc/ts-contracts";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ChevronDownIcon,
  InfoIcon,
  PencilIcon,
  TextIcon,
} from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { useMe } from "@/components/session/session";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate, formatDateTime } from "@/lib/time";
import { useOnlineStatus } from "@/lib/use-online-status";

import { DescriptionField, NAME_MAX } from "./create-project-dialog";
import { useArchiveProject, useRestoreProject, useUpdateProject } from "./project-mutations";

type Open = "rename" | "description" | "about" | null;

/**
 * The project's actions on its name in the breadcrumb (design spec §13.1): rename, edit the
 * description, archive or restore, and "About this project".
 */
export function ProjectMenu({ project, current }: { project: Project; current: boolean }) {
  // On a page below the project (the run route), the name links back to the project's draft and
  // the menu sits on a separate chevron (design spec §13.9).
  const online = useOnlineStatus();
  const [open, setOpen] = useState<Open>(null);
  const update = useUpdateProject();
  const archive = useArchiveProject();
  const restore = useRestoreProject();
  const archived = project.archived_at !== null;
  return (
    <>
      {current ? null : (
        <Link
          href={`/projects/${project.id}`}
          className="min-w-0 truncate px-1 text-body-md text-fg-muted underline-offset-2 hover:underline"
        >
          {project.name}
        </Link>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {current ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 min-w-0 gap-1 px-1.5 text-body-md font-normal"
              aria-current="page"
            >
              <span className="truncate">{project.name}</span>
              <ChevronDownIcon aria-hidden="true" className="size-3.5 text-fg-muted" />
              <span className="sr-only">: project actions</span>
            </Button>
          ) : (
            <Button variant="ghost" size="icon-xs" aria-label={`${project.name}: project actions`}>
              <ChevronDownIcon aria-hidden="true" className="size-3.5 text-fg-muted" />
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          {archived ? (
            <DropdownMenuItem
              disabled={!online || restore.isPending}
              onSelect={() => restore.mutate(project)}
            >
              <ArchiveRestoreIcon aria-hidden="true" />
              Restore
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem disabled={!online} onSelect={() => setOpen("rename")}>
                <PencilIcon aria-hidden="true" />
                Rename…
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!online} onSelect={() => setOpen("description")}>
                <TextIcon aria-hidden="true" />
                Edit description…
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!online || archive.isPending}
                onSelect={() => archive.mutate(project)}
              >
                <ArchiveIcon aria-hidden="true" />
                Archive
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setOpen("about")}>
            <InfoIcon aria-hidden="true" />
            About this project
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RenameDialog
        open={open === "rename"}
        project={project}
        onClose={() => setOpen(null)}
        onSave={(name) => {
          setOpen(null);
          if (name !== project.name) update.mutate({ id: project.id, name });
        }}
      />
      <DescriptionDialog
        open={open === "description"}
        project={project}
        onClose={() => setOpen(null)}
        onSave={(description) => {
          setOpen(null);
          update.mutate({ id: project.id, description: description.trim() || null });
        }}
      />
      <AboutDialog open={open === "about"} project={project} onClose={() => setOpen(null)} />
    </>
  );
}

function RenameDialog({
  open,
  project,
  onClose,
  onSave,
}: {
  open: boolean;
  project: Project;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent>
        {open ? <RenameForm project={project} onClose={onClose} onSave={onSave} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({
  project,
  onClose,
  onSave,
}: {
  project: Project;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(project.name);
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a name.");
      return;
    }
    onSave(trimmed);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <DialogHeader>
        <DialogTitle>Rename the project</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="project-name">Project name</Label>
        <Input
          id="project-name"
          value={name}
          maxLength={NAME_MAX}
          autoFocus
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "project-name-error" : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
        />
        {error ? (
          <p id="project-name-error" className="text-body-sm text-danger-text">
            {error}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">Save name</Button>
      </DialogFooter>
    </form>
  );
}

function DescriptionDialog({
  open,
  project,
  onClose,
  onSave,
}: {
  open: boolean;
  project: Project;
  onClose: () => void;
  onSave: (description: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent>
        {open ? <DescriptionForm project={project} onClose={onClose} onSave={onSave} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function DescriptionForm({
  project,
  onClose,
  onSave,
}: {
  project: Project;
  onClose: () => void;
  onSave: (description: string) => void;
}) {
  const [value, setValue] = useState(project.description ?? "");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(value);
      }}
      className="flex flex-col gap-3"
    >
      <DialogHeader>
        <DialogTitle>Edit the description</DialogTitle>
      </DialogHeader>
      <DescriptionField value={value} onChange={setValue} autoFocus />
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">Save description</Button>
      </DialogFooter>
    </form>
  );
}

function AboutDialog({
  open,
  project,
  onClose,
}: {
  open: boolean;
  project: Project;
  onClose: () => void;
}) {
  const me = useMe().data;
  const byYou = me && project.created_by_user_id === me.user.id;
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{project.name}</DialogTitle>
          <DialogDescription className="whitespace-pre-line">
            {project.description ?? "No description."}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-body-sm">
          <dt className="text-fg-muted">Created</dt>
          <dd>
            <time dateTime={project.created_at} title={formatDateTime(project.created_at)}>
              {formatDate(project.created_at)}
            </time>
            {byYou ? " by you" : ""}
          </dd>
          <dt className="text-fg-muted">Updated</dt>
          <dd>{formatDateTime(project.updated_at)}</dd>
          {project.archived_at ? (
            <>
              <dt className="text-fg-muted">Archived</dt>
              <dd>{formatDateTime(project.archived_at)}</dd>
            </>
          ) : null}
        </dl>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
