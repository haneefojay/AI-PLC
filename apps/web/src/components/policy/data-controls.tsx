"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Download } from "lucide-react";
import { SubmitError } from "@/components/forms/form-kit";
import { useRetryAfter } from "@/components/forms/use-countdown";
import { useMe, useSignOut } from "@/components/session/session";
import { useStepUp, isStepUpCancelled } from "@/components/session/step-up";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { saveFile } from "@/lib/api/exports";
import { api, unwrap } from "@/lib/api/client";
import { useOnlineStatus } from "@/lib/use-online-status";

async function download() {
  const zip = await unwrap(api.GET("/v1/me/export", { parseAs: "blob", cache: "no-store" }));
  saveFile(zip, "zoralogic.zip");
}

export function DataControls() {
  const me = useMe().data;
  const signOut = useSignOut();
  const stepUp = useStepUp();
  const online = useOnlineStatus();
  const [open, setOpen] = useState(false);
  const archive = useMutation({ mutationFn: () => stepUp(download) });
  const wait = useRetryAfter(archive.error);
  const deletion = useMutation({
    mutationFn: () => stepUp(() => unwrap(api.DELETE("/v1/me"))),
    onSuccess: () => signOut(),
  });
  const busy = archive.isPending || deletion.isPending;
  return (
    <div className="grid gap-3">
      <p>
        Your ZIP includes your profile, memberships, policy history and personal workspace with
        verification evidence. Shared projects stay with the team.
      </p>
      {!online && <p role="status">Offline. Reconnect to manage your data.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          disabled={!online || busy || !!wait}
          onClick={() => archive.mutate()}
        >
          <Download aria-hidden />
          {archive.isPending ? "Preparing ZIP…" : "Export my data"}
        </Button>
        {me && !me.platform_role && (
          <AlertDialog
            open={open}
            onOpenChange={(next) => {
              if (!busy) {
                deletion.reset();
                setOpen(next);
              }
            }}
          >
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="text-danger-text" disabled={!online || busy}>
                Delete my account
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Schedule account deletion?</AlertDialogTitle>
                <AlertDialogDescription>
                  This signs you out everywhere immediately and clears local drafts. Export your
                  data first. Use the email link sent to {me.user.email} within seven days to
                  cancel. After that your account and personal workspace will be removed when
                  outstanding work is safe to delete. Shared work, security records and
                  de-identified spending can remain.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {!isStepUpCancelled(deletion.error) && <SubmitError error={deletion.error} />}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
                <Button
                  variant="destructive"
                  disabled={!online || busy}
                  onClick={() => deletion.mutate()}
                >
                  Schedule deletion
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
      {!isStepUpCancelled(archive.error) && (
        <SubmitError error={archive.error} secondsLeft={wait} />
      )}
    </div>
  );
}
