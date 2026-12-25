"use client";
import type { ApprovalReview, Deployment } from "@aiplc/ts-contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DraftLabel } from "@/components/domain/draft-label";
import { levelWords } from "@/components/run/verification-report";
import { isStepUpCancelled, useStepUp } from "@/components/session/step-up";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { approveDeployment, reviewDeployment, rigKey } from "@/lib/api/deploy";
import { isApiError } from "@/lib/api/errors";
import { runQuery } from "@/lib/api/runs";
import { formatDateTime } from "@/lib/time";
import { unavailable } from "./policy";
import { type Access, Issue, TargetHealth, person, program } from "./shared";

function ApprovalIssue({ error }: { error: unknown }) {
  if (!error || isStepUpCancelled(error)) return null;
  if (isApiError(error)) {
    switch (error.code) {
      case "mfa_setup_required":
        return (
          <p role="alert">
            Approval requires two-step verification.{" "}
            <Link className="underline" target="_blank" rel="noopener" href="/settings#security">
              Set up an authenticator in Settings
            </Link>
            , then return here to review.
          </p>
        );
      case "off_site":
        return (
          <p role="alert">Approval refused. Use the site web app on the computer at the rig.</p>
        );
      case "approval_changed":
        return <p role="alert">The review changed or expired. Review the deployment again.</p>;
      case "conflict":
        return (
          <p role="alert">
            This request can no longer be approved. Check the run and target before requesting
            again.
          </p>
        );
    }
  }
  return <Issue title="Could not confirm approval. Check the deployment status." error={error} />;
}

export function Approval({ deployment: d, access }: { deployment: Deployment; access: Access }) {
  const [review, setReview] = useState<ApprovalReview | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const stepUp = useStepUp();
  const token = useMutation({
    gcTime: 0,
    mutationFn: async () => {
      const result = await stepUp(() => reviewDeployment(d.id));
      setReview(result);
    },
  });
  const close = () => {
    setReview(null);
  };
  if (access.site.isPending) return <p>Checking site access…</p>;
  if (!access.local || access.site.data?.target_id !== d.target_id)
    return <p>Approval unavailable off site. Open the site web app at this target’s rig.</p>;
  if (!access.admin) return <p>An owner or administrator must approve this request.</p>;
  if (!access.wide) return <p>Review on the rig computer with a larger screen.</p>;
  return (
    <>
      <Button
        ref={trigger}
        variant="action"
        disabled={token.isPending}
        onClick={() => token.mutate()}
      >
        Review &amp; approve
      </Button>
      <ApprovalIssue error={token.error} />
      {review ? (
        <DeployApprovalDialog
          review={review}
          org={access.org}
          close={close}
          restoreFocus={() => trigger.current?.focus()}
        />
      ) : null}
    </>
  );
}

export function DeployApprovalDialog({
  review,
  org,
  close,
  restoreFocus,
}: {
  review: ApprovalReview;
  org: string;
  close: () => void;
  restoreFocus: () => void;
}) {
  const d = review.deployment;
  const run = useQuery(runQuery(d.run_id));
  const [name, setName] = useState("");
  const [version, setVersion] = useState("");
  const [present, setPresent] = useState(false);
  const [expired, setExpired] = useState(false);
  const cache = useQueryClient();
  const stepUp = useStepUp();
  const expires = Date.parse(review.expires_at);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, expires - Date.now()));
    return () => clearTimeout(timer);
  }, [expires]);
  const submit = useMutation({
    gcTime: 0,
    mutationFn: () =>
      stepUp(() =>
        approveDeployment(d.id, {
          token: review.token,
          program_name: name,
          program_version: Number(version),
          at_rig: true,
        }),
      ),
    onSuccess: () => {
      close();
      void cache.invalidateQueries({ queryKey: rigKey });
    },
    onError: () => {
      void cache.invalidateQueries({ queryKey: rigKey });
    },
  });
  const verified =
    run.isSuccess &&
    !unavailable(run.data) &&
    run.data.id === d.run_id &&
    run.data.project_id === d.project_id &&
    run.data.plant_id === review.profile.plant &&
    run.data.program_sha256 === d.program_sha256 &&
    run.data.program_id === d.program_id;
  const matches = name === d.program_name && version === String(d.program_version);
  const invalid =
    expired ||
    !Number.isFinite(expires) ||
    (isApiError(submit.error) &&
      [
        "approval_changed",
        "conflict",
        "off_site",
        "forbidden",
        "network_error",
        "invalid_response",
      ].includes(submit.error.code));
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !submit.isPending) close();
      }}
    >
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
        className="max-h-[90dvh] overflow-auto text-body-md [overflow-wrap:anywhere] data-[size=default]:sm:max-w-2xl"
      >
        <AlertDialogTitle>Approve and deploy {program(d)}</AlertDialogTitle>
        <AlertDialogDescription>
          Requested by {person(d.requested_by)}. This approval applies to this deployment only.
        </AlertDialogDescription>
        {review.same_person ? (
          <strong className="text-warning-text">You are approving your own request.</strong>
        ) : null}
        <DraftLabel />
        <p className="font-mono text-code-sm">{d.program_sha256}</p>
        <Issue error={run.error} />
        {verified && run.data ? (
          <p>
            Passed · {levelWords(run.data.verification_level)} ·{" "}
            <Link
              href={"/reports/" + d.run_id}
              target="_blank"
              rel="noopener"
              className="underline"
            >
              Verification report
            </Link>
          </p>
        ) : (
          <p role="status">
            {run.isPending
              ? "Checking verification…"
              : "Cannot confirm the verified program version."}
          </p>
        )}
        <div>
          <strong>
            {d.target_name} · v{d.target_version} · {String(review.profile.plant)}
          </strong>
          <TargetHealth org={org} id={d.target_id} />
        </div>
        <p>
          {review.replaces
            ? "This stops and replaces " + program(review.replaces) + "."
            : "No previous deployment will be replaced."}
        </p>
        <p className="border-l-2 border-warning-border bg-warning-surface p-2 text-warning-text">
          Use the hardwired emergency stop for danger. Software cannot replace it.
        </p>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4"
            checked={present}
            onChange={(e) => setPresent(e.target.checked)}
          />
          I am at the rig and can see the tanks, pumps and valve.
        </label>
        <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
          <label>
            Type the program name
            <Input
              autoComplete="off"
              spellCheck={false}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Type version {d.program_version}
            <Input
              inputMode="numeric"
              autoComplete="off"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
          </label>
        </div>
        {name && version && !matches ? (
          <p role="alert">
            Match the name exactly, including case, and enter the version number without “v”.
          </p>
        ) : null}
        <p role="status">
          {expired
            ? "Review expired. Cancel and review again."
            : "Review expires " + formatDateTime(review.expires_at)}
        </p>
        <ApprovalIssue error={submit.error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submit.isPending}>Cancel</AlertDialogCancel>
          <Button
            variant="action"
            disabled={submit.isPending || invalid || !verified || !matches || !present}
            onClick={() => {
              if (Date.now() >= expires) setExpired(true);
              else submit.mutate();
            }}
          >
            Approve and deploy
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
