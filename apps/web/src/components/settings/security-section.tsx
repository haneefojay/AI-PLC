"use client";

import type { TotpSetupResponse } from "@aiplc/ts-contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, CopyIcon, DownloadIcon, ShieldCheckIcon } from "lucide-react";
import { useState, type FormEvent } from "react";

import { StatusBadge } from "@/components/domain/status-badge";
import { ErrorState } from "@/components/domain/error-state";
import { Field, FormAlert, SubmitError } from "@/components/forms/form-kit";
import { fieldErrors, formError } from "@/components/forms/field-errors";
import { useRetryAfter } from "@/components/forms/use-countdown";
import { isStepUpCancelled, useStepUp } from "@/components/session/step-up";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  changePassword,
  confirmTotp,
  disableTotp,
  meKey,
  mfaQuery,
  regenerateRecoveryCodes,
  sessionsQuery,
  startTotpSetup,
} from "@/lib/api/auth";

import { EndOtherSessionsOffer } from "./end-other-sessions";
import { QrCode } from "./qr-code";
import { SettingsSection, SubHeading } from "./settings-layout";

export function SecuritySection() {
  return (
    <SettingsSection id="security" title="Security">
      <PasswordChange />
      <div className="h-px bg-border" />
      <TwoStepVerification />
    </SettingsSection>
  );
}

// --- password ---------------------------------------------------------------------------------

function PasswordChange() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => changePassword(current, next),
    onSuccess: () => {
      setCurrent("");
      setNext("");
      void queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey });
      void queryClient.invalidateQueries({ queryKey: meKey });
    },
  });
  const wait = useRetryAfter(mutation.error);
  const errors = fieldErrors(mutation.error);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!current || !next || wait > 0) return;
    mutation.mutate();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <SubHeading>Password</SubHeading>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Current password"
          name="current_password"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => {
            setCurrent(e.target.value);
            if (mutation.isSuccess) mutation.reset();
          }}
          error={errors.current_password}
        />
        <Field
          label="New password"
          name="new_password"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => {
            setNext(e.target.value);
            if (mutation.isSuccess) mutation.reset();
          }}
          error={errors.new_password}
          help="At least 8 characters. Common passwords are refused."
        />
      </div>
      <SubmitError
        error={formError(mutation.error, ["current_password", "new_password"])}
        secondsLeft={wait}
        title="Could not change the password"
      />
      {mutation.isSuccess ? (
        <FormAlert tone="neutral">
          Password changed. Your other sessions were signed out, and this one stays signed in.
        </FormAlert>
      ) : null}
      <div>
        <Button
          type="submit"
          variant="outline"
          disabled={!current || !next || mutation.isPending || wait > 0}
        >
          {mutation.isPending ? "Changing" : "Change password"}
        </Button>
      </div>
    </form>
  );
}

// --- two-step verification ---------------------------------------------------------------------

type Stage =
  | { kind: "idle" }
  | { kind: "setup"; setup: TotpSetupResponse }
  | { kind: "codes"; codes: string[]; reason: "enabled" | "regenerated" }
  | { kind: "disabled" };

function TwoStepVerification() {
  const status = useQuery(mfaQuery);
  const stepUp = useStepUp();
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [confirmOff, setConfirmOff] = useState(false);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: mfaQuery.queryKey });
    void queryClient.invalidateQueries({ queryKey: meKey });
  };

  const setup = useMutation({
    mutationFn: () => stepUp(startTotpSetup),
    onSuccess: (data) => setStage({ kind: "setup", setup: data }),
  });
  const regenerate = useMutation({
    mutationFn: () => stepUp(regenerateRecoveryCodes),
    onSuccess: (data) => {
      refresh();
      setStage({ kind: "codes", codes: data.recovery_codes, reason: "regenerated" });
    },
  });
  const turnOff = useMutation({
    mutationFn: () => stepUp(disableTotp),
    onSuccess: () => {
      refresh();
      setStage({ kind: "disabled" });
    },
  });
  const actionError = [setup.error, regenerate.error, turnOff.error].find(
    (e) => e && !isStepUpCancelled(e),
  );

  let body;
  if (status.isPending) {
    body = <Skeleton className="h-4 w-64" />;
  } else if (status.isError) {
    body = (
      <ErrorState
        title="Could not load two-step verification"
        error={status.error}
        onRetry={() => void status.refetch()}
        retrying={status.isFetching}
      />
    );
  } else if (stage.kind === "setup") {
    body = (
      <TotpSetup
        setup={stage.setup}
        onCancel={() => setStage({ kind: "idle" })}
        onEnabled={(codes) => {
          refresh();
          setStage({ kind: "codes", codes, reason: "enabled" });
        }}
      />
    );
  } else if (stage.kind === "codes") {
    body = (
      <>
        <RecoveryCodes codes={stage.codes} onDone={() => setStage({ kind: "idle" })} />
        {stage.reason === "enabled" ? (
          <EndOtherSessionsOffer reason="Two-step verification is on." />
        ) : null}
      </>
    );
  } else if (status.data.totp_enabled) {
    const remaining = status.data.recovery_codes_remaining;
    body = (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="success" icon={ShieldCheckIcon} label="On" />
          <span className="text-body-md">Sign-in asks for a code from your authenticator app.</span>
        </div>
        <p className="text-body-md">
          Recovery codes left: <span className="font-mono tabular-nums">{remaining}</span> of 10.{" "}
          {remaining < 3 ? <StatusBadge tone="warning" label="Create new codes soon" /> : null}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={regenerate.isPending}
            onClick={() => regenerate.mutate()}
          >
            Create new recovery codes
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-danger-text"
            disabled={turnOff.isPending}
            onClick={() => setConfirmOff(true)}
          >
            Turn off
          </Button>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col items-start gap-3">
        {stage.kind === "disabled" ? (
          <EndOtherSessionsOffer reason="Two-step verification is off." />
        ) : null}
        <p className="text-body-md">
          Off. Add an authenticator app (for example Google Authenticator, Microsoft Authenticator
          or a password manager) so that signing in also needs a code from it.
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={setup.isPending}
          onClick={() => setup.mutate()}
        >
          {setup.isPending ? "Starting" : "Add an authenticator app"}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <SubHeading>Two-step verification</SubHeading>
      {body}
      <SubmitError error={actionError} />
      <AlertDialog open={confirmOff} onOpenChange={setConfirmOff}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Turn off two-step verification?</AlertDialogTitle>
            <AlertDialogDescription>
              Signing in will need only your password. Your recovery codes stop working.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it on</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => turnOff.mutate()}>
              Turn off
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** "JBSW Y3DP EHPK 3PXP": the secret in groups of four for typing. */
export function groupSecret(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, "$1 ");
}

function TotpSetup({
  setup,
  onCancel,
  onEnabled,
}: {
  setup: TotpSetupResponse;
  onCancel: () => void;
  onEnabled: (codes: string[]) => void;
}) {
  const [code, setCode] = useState("");
  const stepUp = useStepUp();
  const mutation = useMutation({
    mutationFn: () => stepUp(() => confirmTotp(code.trim())),
    onSuccess: (data) => onEnabled(data.recovery_codes),
  });
  const error = isStepUpCancelled(mutation.error) ? null : mutation.error;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.trim()) mutation.mutate();
  };
  return (
    <div className="flex flex-col gap-3 rounded-sm border border-border p-3">
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-body-md">
        <li>Scan the code with your authenticator app, or type the key into it.</li>
        <li>Enter the 6-digit code the app shows, then turn it on.</li>
      </ol>
      <div className="flex flex-wrap items-start gap-4">
        <QrCode value={setup.otpauth_uri} label="QR code for your authenticator app" />
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-body-sm text-fg-muted">Key</span>
          <code className="font-mono text-code-md break-all">{groupSecret(setup.secret)}</code>
          <CopyText value={setup.secret} label="Copy key" />
        </div>
      </div>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2" noValidate>
        <Field
          label="Code from the app"
          name="code"
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={6}
          className="w-48"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <Button type="submit" disabled={!code.trim() || mutation.isPending}>
          {mutation.isPending ? "Turning on" : "Turn on"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </form>
      <SubmitError error={error} title="Could not turn on two-step verification" />
    </div>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = `Zoralogic recovery codes\n\n${codes.join("\n")}\n\nEach code works once.\n`;
  const href = `data:text/plain;charset=utf-8,${encodeURIComponent(text)}`;
  return (
    <div className="flex flex-col gap-3 rounded-sm border border-border p-3">
      <FormAlert tone="warning">
        Save these recovery codes now. They will not be shown again. Each code signs you in once if
        you lose your authenticator app.
      </FormAlert>
      <ul
        aria-label="Recovery codes"
        className="grid w-fit grid-cols-2 gap-x-6 gap-y-1 rounded-sm bg-sunken px-4 py-3 font-mono text-code-md"
      >
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <CopyText value={codes.join("\n")} label="Copy all" />
        <Button variant="outline" size="sm" asChild>
          <a href={href} download="zoralogic-recovery-codes.txt">
            <DownloadIcon aria-hidden="true" />
            Download .txt
          </a>
        </Button>
        <Button size="sm" onClick={onDone}>
          I have saved these codes
        </Button>
      </div>
    </div>
  );
}

function CopyText({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      className="w-fit"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard blocked: the text stays selectable.
        }
      }}
    >
      {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
      {copied ? "Copied" : label}
    </Button>
  );
}
