"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Field, SubmitError } from "@/components/forms/form-kit";
import { fieldErrors, formError } from "@/components/forms/field-errors";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createProject, projectKey, projectsKey } from "@/lib/api/projects";

export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 2000;

/** "New project" (projects.md): name 1–120, description up to 2000; opens the new project. */
export function CreateProjectDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open ? <CreateProjectForm onCancel={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function CreateProjectForm({ onCancel }: { onCancel: () => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const queryClient = useQueryClient();
  const router = useRouter();
  const mutation = useMutation({
    mutationFn: () => createProject({ name: name.trim(), description: description.trim() || null }),
    onSuccess: (project) => {
      queryClient.setQueryData(projectKey(project.id), project);
      void queryClient.invalidateQueries({ queryKey: projectsKey });
      router.push(`/projects/${project.id}`);
    },
  });
  const errors = fieldErrors(mutation.error);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) mutation.mutate();
  };
  return (
    <form onSubmit={submit} className="grid gap-3" noValidate>
      <DialogHeader>
        <DialogTitle>New project</DialogTitle>
        <DialogDescription>
          A project holds one process: its description, its confirmed I/O spec, its programs and
          their verification runs.
        </DialogDescription>
      </DialogHeader>
      <Field
        label="Name"
        name="name"
        required
        autoFocus
        maxLength={NAME_MAX}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
        help="For example “Wastewater SBR rig”."
      />
      <DescriptionField value={description} onChange={setDescription} error={errors.description} />
      <SubmitError
        error={formError(mutation.error, ["name", "description"])}
        title="Could not create the project"
      />
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!name.trim() || mutation.isPending}>
          {mutation.isPending ? "Creating" : "Create project"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Description with a character counter once it gets close to the limit. */
export function DescriptionField({
  value,
  onChange,
  error,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  autoFocus?: boolean;
}) {
  const length = value.length;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="project-description">
        Description <span className="font-normal text-fg-muted">(optional)</span>
      </Label>
      <Textarea
        id="project-description"
        name="description"
        rows={4}
        maxLength={DESCRIPTION_MAX}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby="project-description-help"
      />
      <p id="project-description-help" className="flex justify-between text-body-sm text-fg-muted">
        <span>
          {error ?? "The process in a sentence or two: plant, equipment, what it must do."}
        </span>
        {length > DESCRIPTION_MAX - 200 ? (
          <span className="font-mono tabular-nums">
            {length} / {DESCRIPTION_MAX}
          </span>
        ) : null}
      </p>
    </div>
  );
}
