"use client";

import { useMutation } from "@tanstack/react-query";
import { CircleArrowRightIcon } from "lucide-react";

import { formatWait, useRetryAfter } from "@/components/forms/use-countdown";
import { useMe } from "@/components/session/session";
import { Button } from "@/components/ui/button";
import { resendVerification } from "@/lib/api/auth";
import { isApiError } from "@/lib/api/errors";

/** Shown under the header until the email address is verified (design spec §12.5). */
export function VerifyEmailBanner() {
  const me = useMe().data;
  const resend = useMutation({ mutationFn: resendVerification });
  const wait = useRetryAfter(resend.error, 3600);
  if (!me || me.user.email_verified) return null;
  let note: string | null = null;
  if (resend.isSuccess) note = "Link sent. Check your inbox.";
  else if (wait > 0) note = `You can request another link in ${formatWait(wait)}.`;
  else if (resend.isError && !(isApiError(resend.error) && resend.error.code === "rate_limited"))
    note = "Could not send the link. Try again shortly.";
  return (
    <div
      role="region"
      aria-label="Email verification"
      className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-action-border bg-action-surface px-3 py-1 text-body-sm text-fg"
    >
      <CircleArrowRightIcon aria-hidden="true" className="size-4 shrink-0 text-action-text" />
      <p className="min-w-0">
        Verify your email address to invite people and, from B4, to start runs. We sent a link to{" "}
        <strong className="font-semibold">{me.user.email}</strong>.
      </p>
      <Button
        variant="outline"
        size="xs"
        disabled={resend.isPending || wait > 0 || resend.isSuccess}
        onClick={() => resend.mutate()}
      >
        {resend.isPending ? "Sending" : "Resend link"}
      </Button>
      {note ? (
        <span role="status" className="text-fg-muted">
          {note}
        </span>
      ) : null}
    </div>
  );
}
