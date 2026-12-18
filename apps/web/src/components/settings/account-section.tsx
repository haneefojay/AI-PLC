"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { StatusBadge } from "@/components/domain/status-badge";
import { Field, SubmitError } from "@/components/forms/form-kit";
import { fieldErrors, formError } from "@/components/forms/field-errors";
import { formatWait, useRetryAfter } from "@/components/forms/use-countdown";
import { useMe } from "@/components/session/session";
import { Button } from "@/components/ui/button";
import { meKey, resendVerification, updateDisplayName } from "@/lib/api/auth";

import { SettingsSection } from "./settings-layout";

export function AccountSection() {
  const me = useMe().data!;
  const [name, setName] = useState(me.user.display_name);
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: () => updateDisplayName(name.trim()),
    onSuccess: (next) => queryClient.setQueryData(meKey, next),
  });
  const resend = useMutation({ mutationFn: resendVerification });
  const resendWait = useRetryAfter(resend.error, 3600);
  const errors = fieldErrors(save.error);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) save.mutate();
  };
  const changed = name.trim() !== me.user.display_name;
  return (
    <SettingsSection id="account" title="Account">
      <form onSubmit={submit} className="flex items-end gap-2" noValidate>
        <Field
          className="flex-1"
          label="Display name"
          name="display_name"
          autoComplete="name"
          maxLength={80}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            save.reset();
          }}
          error={errors.display_name}
        />
        <Button
          type="submit"
          variant="outline"
          disabled={!changed || !name.trim() || save.isPending}
        >
          {save.isPending ? "Saving" : save.isSuccess && !changed ? "Saved" : "Save"}
        </Button>
      </form>
      <SubmitError error={formError(save.error, ["display_name"])} />
      <div className="flex flex-col gap-1.5">
        <span className="text-body-md font-medium">Email</span>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body-md">{me.user.email}</span>
          {me.user.email_verified ? (
            <StatusBadge tone="success" label="Verified" />
          ) : (
            <>
              <StatusBadge tone="warning" label="Not verified" />
              <Button
                variant="outline"
                size="xs"
                disabled={resend.isPending || resend.isSuccess || resendWait > 0}
                onClick={() => resend.mutate()}
              >
                {resend.isSuccess ? "Link sent" : resend.isPending ? "Sending" : "Resend link"}
              </Button>
              {resendWait > 0 ? (
                <span role="status" className="text-body-sm text-fg-muted">
                  You can request another link in {formatWait(resendWait)}.
                </span>
              ) : null}
            </>
          )}
        </div>
        <p className="text-body-sm text-fg-muted">
          The email address is the sign-in name and cannot be changed yet.
        </p>
      </div>
    </SettingsSection>
  );
}
