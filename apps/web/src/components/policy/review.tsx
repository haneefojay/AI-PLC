"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Me } from "@aiplc/ts-contracts";
import { Button } from "@/components/ui/button";
import { SubmitError } from "@/components/forms/form-kit";
import { useSignOut } from "@/components/session/session";
import { api, unwrap } from "@/lib/api/client";
import { meKey } from "@/lib/api/auth";
import { useOnlineStatus } from "@/lib/use-online-status";
import { PolicyText, terms, privacy } from "./documents";
import { DataControls } from "./data-controls";

export default function Review({ me }: { me: Me }) {
  const signOut = useSignOut();
  const online = useOnlineStatus();
  const cache = useQueryClient();
  const matches =
    me.policy.terms_version === terms.version && me.policy.privacy_version === privacy.version;
  const accept = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/v1/me/terms", {
          body: { terms_version: terms.version, privacy_version: privacy.version },
        }),
      ),
    onSettled: () => cache.invalidateQueries({ queryKey: meKey }),
  });
  return (
    <main className="mx-auto grid max-w-180 gap-4 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-headline-md">Review the terms and privacy notice</h1>
        <Button variant="outline" disabled={accept.isPending} onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
      <p className="wrap-anywhere">
        Signed in as {me.user.email}. Review both documents to continue to Zoralogic.
      </p>
      <div className="grid gap-5 rounded border border-border bg-panel p-4">
        <PolicyText document={terms} />
        <PolicyText document={privacy} />
        {!matches ? (
          <div role="alert">
            The policies have changed.{" "}
            <Button variant="outline" onClick={() => location.reload()}>
              Reload current policies
            </Button>
          </div>
        ) : (
          <Button
            className="h-auto min-h-8 w-fit whitespace-normal"
            disabled={accept.isPending || !online}
            onClick={() => accept.mutate()}
          >
            Accept terms and privacy notice
          </Button>
        )}
        <SubmitError error={accept.error} />
      </div>
      <details>
        <summary className="cursor-pointer py-2 text-title-sm">
          Export or delete my account without accepting
        </summary>
        <DataControls />
      </details>
    </main>
  );
}
