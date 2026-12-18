"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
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
import { meKey, setActiveOrganization } from "@/lib/api/auth";
import { createOrganization } from "@/lib/api/organizations";
import { projectsKey } from "@/lib/api/projects";

/**
 * "Create team organisation" (organizations.md §3): the creator is its owner. The new
 * organisation becomes the active one, so its (empty) project list opens next.
 */
export function CreateOrganizationDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open ? (
          <CreateOrganizationForm
            onDone={() => {
              onOpenChange(false);
              onCreated?.();
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CreateOrganizationForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => {
      const organization = await createOrganization(name.trim());
      return setActiveOrganization(organization.id);
    },
    onSuccess: (me) => {
      queryClient.setQueryData(meKey, me);
      void queryClient.invalidateQueries({ queryKey: projectsKey });
      onDone();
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
        <DialogTitle>Create team organisation</DialogTitle>
        <DialogDescription>
          A team organisation holds shared projects. You will be its owner and can invite others.
        </DialogDescription>
      </DialogHeader>
      <Field
        label="Name"
        name="name"
        autoComplete="organization"
        maxLength={80}
        required
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
        help="Up to 80 characters, for example “Demo Water Works”."
      />
      <SubmitError error={formError(mutation.error, ["name"])} />
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={!name.trim() || mutation.isPending}>
          {mutation.isPending ? "Creating" : "Create organisation"}
        </Button>
      </DialogFooter>
    </form>
  );
}
