"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Field, FormAlert, SubmitError } from "@/components/forms/form-kit";
import { fieldErrors, formError } from "@/components/forms/field-errors";
import { useRetryAfter } from "@/components/forms/use-countdown";
import { broadcastSession, INVITATION_TOKEN_KEY } from "@/components/session/client-state";
import { Button } from "@/components/ui/button";
import { signIn, signInMfa } from "@/lib/api/auth";
import { safeNextPath } from "@/lib/session/routes";

import { AuthCard, AuthCardSkeleton } from "./auth-layout";
import { useSignedInRedirect } from "./use-signed-in-redirect";

/** `/sign-in` (design spec §12.3): password, then the TOTP or recovery-code step when MFA is on. */
export function SignInScreen() {
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const expired = params.get("reason") === "expired";
  const { checking } = useSignedInRedirect(next);
  const [step, setStep] = useState<"password" | "mfa">("password");
  const [email, setEmail] = useState("");
  const [restartNote, setRestartNote] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const router = useRouter();

  const finish = () => {
    // Nothing of an earlier session may survive in the cache.
    queryClient.clear();
    broadcastSession({ type: "signed-in" });
    // An invitation opened before signing in is picked up again (design spec §12.4).
    router.replace(!params.get("next") && hasPendingInvitation() ? "/invitations/accept" : next);
  };

  if (checking) return <AuthCardSkeleton />;

  if (step === "mfa") {
    return (
      <MfaStep
        email={email}
        onSignedIn={finish}
        onRestart={(note) => {
          setRestartNote(note);
          setStep("password");
        }}
      />
    );
  }
  return (
    <PasswordStep
      email={email}
      onEmailChange={setEmail}
      notice={restartNote ?? (expired ? "Your session ended. Sign in again to continue." : null)}
      onSignedIn={finish}
      onMfaRequired={() => {
        setRestartNote(null);
        setStep("mfa");
      }}
    />
  );
}

function PasswordStep({
  email,
  onEmailChange,
  notice,
  onSignedIn,
  onMfaRequired,
}: {
  email: string;
  onEmailChange: (email: string) => void;
  notice: string | null;
  onSignedIn: () => void;
  onMfaRequired: () => void;
}) {
  const [password, setPassword] = useState("");
  const mutation = useMutation({
    mutationFn: () => signIn(email.trim(), password),
    onSuccess: (status) => (status === "mfa_required" ? onMfaRequired() : onSignedIn()),
  });
  const wait = useRetryAfter(mutation.error);
  const errors = fieldErrors(mutation.error);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password || wait > 0) return;
    mutation.mutate();
  };
  return (
    <AuthCard
      title="Sign in to Zoralogic"
      description="Use the email address and password of your account."
      footer={
        <p className="text-fg-muted">
          No account yet?{" "}
          <Link href="/sign-up" className="text-primary underline-offset-2 hover:underline">
            Create an account
          </Link>
        </p>
      }
    >
      {notice ? <FormAlert tone="neutral">{notice}</FormAlert> : null}
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          autoFocus
          required
          value={email}
          onChange={(e) => onEmailChange(e.target.value)}
          error={errors.email}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          labelAside={
            <Link
              href="/forgot-password"
              className="text-body-sm text-primary underline-offset-2 hover:underline"
            >
              Forgot password?
            </Link>
          }
        />
        <SubmitError
          error={formError(mutation.error, ["email", "password"])}
          secondsLeft={wait}
          title="Could not sign in"
        />
        <Button
          type="submit"
          className="w-full"
          disabled={mutation.isPending || wait > 0 || !email.trim() || !password}
        >
          {mutation.isPending ? "Signing in" : "Sign in"}
        </Button>
      </form>
    </AuthCard>
  );
}

function MfaStep({
  email,
  onSignedIn,
  onRestart,
}: {
  email: string;
  onSignedIn: () => void;
  onRestart: (note: string | null) => void;
}) {
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState("");
  const mutation = useMutation({
    mutationFn: () => signInMfa(code.trim()),
    onSuccess: onSignedIn,
  });
  const wait = useRetryAfter(mutation.error);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim() || wait > 0) return;
    mutation.mutate();
  };
  return (
    <AuthCard
      title="Two-step verification"
      description={
        <>
          Signing in as <strong className="font-semibold text-fg">{email}</strong>.{" "}
          {recovery
            ? "Enter one of your recovery codes. Each code works once."
            : "Enter the 6-digit code from your authenticator app."}
        </>
      }
      footer={
        <Button
          variant="link"
          size="xs"
          className="self-start px-0"
          onClick={() => onRestart(null)}
        >
          Start again
        </Button>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        {recovery ? (
          <Field
            key="recovery"
            label="Recovery code"
            name="code"
            autoComplete="one-time-code"
            autoFocus
            spellCheck={false}
            className="font-mono"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        ) : (
          <Field
            key="totp"
            label="Authentication code"
            name="code"
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
        <SubmitError error={mutation.error} secondsLeft={wait} title="Could not verify the code" />
        <Button
          type="submit"
          className="w-full"
          disabled={mutation.isPending || wait > 0 || !code.trim()}
        >
          {mutation.isPending ? "Verifying" : "Verify"}
        </Button>
        <Button
          variant="link"
          size="xs"
          className="self-start px-0"
          onClick={() => {
            setRecovery((r) => !r);
            setCode("");
            mutation.reset();
          }}
        >
          {recovery ? "Use your authenticator app" : "Use a recovery code"}
        </Button>
      </form>
    </AuthCard>
  );
}

function hasPendingInvitation(): boolean {
  try {
    return sessionStorage.getItem(INVITATION_TOKEN_KEY) !== null;
  } catch {
    return false;
  }
}
