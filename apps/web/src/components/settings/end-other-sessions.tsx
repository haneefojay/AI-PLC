"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { FormAlert, SubmitError } from "@/components/forms/form-kit";
import { isStepUpCancelled, useStepUp } from "@/components/session/step-up";
import { Button } from "@/components/ui/button";
import { revokeOtherSessions, sessionsQuery } from "@/lib/api/auth";

/**
 * After a security change, offer to end the account's other sessions (ASVS 5.0 V7.4.3, design
 * spec §12.8). Ending other sessions needs a recent step-up (auth.md §7.5).
 */
export function EndOtherSessionsOffer({ reason }: { reason: string }) {
  const stepUp = useStepUp();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => stepUp(revokeOtherSessions),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey }),
  });
  if (mutation.isSuccess) {
    return <FormAlert tone="neutral">Your other sessions were signed out.</FormAlert>;
  }
  const error = isStepUpCancelled(mutation.error) ? null : mutation.error;
  return (
    <FormAlert tone="action">
      <div className="flex flex-col items-start gap-2">
        <p>{reason} Sign out your other sessions too?</p>
        <Button
          variant="action"
          size="sm"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          {mutation.isPending ? "Signing out" : "Sign out other sessions"}
        </Button>
        <SubmitError error={error} />
      </div>
    </FormAlert>
  );
}
