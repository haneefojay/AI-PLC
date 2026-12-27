"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleCheckIcon, LoaderCircleIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { Field, FormAlert, SubmitError } from "@/components/forms/form-kit";
import { fieldErrors, formError } from "@/components/forms/field-errors";
import { useRetryAfter } from "@/components/forms/use-countdown";
import { INVITATION_TOKEN_KEY } from "@/components/session/client-state";
import { useMe } from "@/components/session/session";
import { Button } from "@/components/ui/button";
import {
  confirmPasswordReset,
  cancelDeletion,
  recoverMfa,
  meKey,
  resendVerification,
  setActiveOrganization,
  verifyEmail,
} from "@/lib/api/auth";
import { isApiError } from "@/lib/api/errors";
import { acceptInvitation } from "@/lib/api/organizations";
import { signInUrl } from "@/lib/session/routes";

import { AuthCard, AuthCardSkeleton } from "./auth-layout";
import { useFragmentToken } from "./use-fragment-token";

const LINK_CLASS = "text-primary underline-offset-2 hover:underline";

/** One message for every bad link: unknown, expired or used (auth.md §5). */
function InvalidLink({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AuthCard title={title}>
      <FormAlert tone="danger">This link is invalid or has expired.</FormAlert>
      <div className="text-body-md text-fg-muted">{children}</div>
    </AuthCard>
  );
}

// --- /verify-email ----------------------------------------------------------------------------

export function VerifyEmailScreen() {
  const fragment = useFragmentToken();
  const me = useMe();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: verifyEmail,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: meKey }),
  });
  const sent = useRef(false);
  const { mutate } = mutation;
  useEffect(() => {
    if (fragment.status === "ready" && !sent.current) {
      sent.current = true;
      mutate(fragment.token);
    }
  }, [fragment, mutate]);

  const next = me.data ? (
    <Button asChild className="w-full">
      <Link href="/projects">Go to projects</Link>
    </Button>
  ) : (
    <Button asChild className="w-full">
      <Link href="/sign-in">Sign in</Link>
    </Button>
  );
  const getNewLink = (
    <>
      Sign in and use <strong className="text-fg">Resend link</strong> in the banner or in Settings
      to get a new verification email.
    </>
  );

  if (fragment.status === "missing") {
    return <InvalidLink title="Verify your email">{getNewLink}</InvalidLink>;
  }
  if (mutation.isError) {
    if (isApiError(mutation.error) && mutation.error.code === "invalid_token") {
      return <InvalidLink title="Verify your email">{getNewLink}</InvalidLink>;
    }
    return (
      <AuthCard title="Verify your email">
        <SubmitError error={mutation.error} title="Could not verify the email address" />
        <Button
          variant="outline"
          onClick={() => fragment.status === "ready" && mutation.mutate(fragment.token)}
        >
          Try again
        </Button>
      </AuthCard>
    );
  }
  if (mutation.isSuccess) {
    return (
      <AuthCard title="Email verified">
        <p className="flex items-start gap-2 text-body-md" role="status">
          <CircleCheckIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-success-text"
          />
          Your email address is verified.
        </p>
        {next}
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Verify your email">
      <p className="flex items-center gap-2 text-body-md" role="status">
        <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin text-fg-muted" />
        Verifying your email…
      </p>
    </AuthCard>
  );
}

// --- /reset-password --------------------------------------------------------------------------

export function ResetPasswordScreen() {
  const fragment = useFragmentToken();
  const [password, setPassword] = useState("");
  const mutation = useMutation({
    mutationFn: (token: string) => confirmPasswordReset(token, password),
  });
  const wait = useRetryAfter(mutation.error);
  const errors = fieldErrors(mutation.error);
  const newLink = (
    <>
      <Link href="/forgot-password" className={LINK_CLASS}>
        Request a new reset link
      </Link>
      . Each link works once, for 30 minutes.
    </>
  );

  if (fragment.status === "reading") return <AuthCardSkeleton />;
  if (
    fragment.status === "missing" ||
    (isApiError(mutation.error) && mutation.error.code === "invalid_token")
  ) {
    return <InvalidLink title="Set a new password">{newLink}</InvalidLink>;
  }
  if (mutation.isSuccess) {
    return (
      <AuthCard title="Password changed">
        <p className="flex items-start gap-2 text-body-md" role="status">
          <CircleCheckIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-success-text"
          />
          Your password was changed and every session was signed out.
        </p>
        <Button asChild className="w-full">
          <Link href="/sign-in">Sign in</Link>
        </Button>
      </AuthCard>
    );
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!password || wait > 0) return;
    mutation.mutate(fragment.token);
  };
  return (
    <AuthCard
      title="Set a new password"
      description="Every session of your account is signed out when the password changes."
    >
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <Field
          label="New password"
          name="new_password"
          type="password"
          autoComplete="new-password"
          autoFocus
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.new_password ?? errors.password}
          help="At least 8 characters. Common passwords are refused."
        />
        <SubmitError
          error={formError(mutation.error, ["new_password", "password"])}
          secondsLeft={wait}
        />
        <Button
          type="submit"
          className="w-full"
          disabled={mutation.isPending || wait > 0 || !password}
        >
          {mutation.isPending ? "Saving" : "Set new password"}
        </Button>
      </form>
    </AuthCard>
  );
}

// --- /invitations/accept ----------------------------------------------------------------------

function readStoredInvitation(): string | null {
  try {
    return sessionStorage.getItem(INVITATION_TOKEN_KEY);
  } catch {
    return null;
  }
}

function storeInvitation(token: string | null) {
  try {
    if (token) sessionStorage.setItem(INVITATION_TOKEN_KEY, token);
    else sessionStorage.removeItem(INVITATION_TOKEN_KEY);
  } catch {
    // Storage blocked: the user opens the link again after signing in.
  }
}

/**
 * `/invitations/accept` (organizations.md §4). Accepting needs a signed-in user whose verified
 * email is the invited one. A signed-out visitor's token waits in this tab's sessionStorage while
 * they sign in or register (design spec §12.4).
 */
export function AcceptInvitationScreen() {
  const fragment = useFragmentToken();
  const me = useMe();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [tokenRead, setTokenRead] = useState(false);

  useEffect(() => {
    if (fragment.status === "reading") return;
    const found = fragment.status === "ready" ? fragment.token : readStoredInvitation();
    storeInvitation(found);
    // The token is only known after the fragment was read in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(found);
    setTokenRead(true);
  }, [fragment]);

  const accept = useMutation({
    mutationFn: async (value: string) => {
      const organization = await acceptInvitation(value);
      const nextMe = await setActiveOrganization(organization.id);
      return { organization, nextMe };
    },
    onSuccess: ({ nextMe }) => {
      storeInvitation(null);
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      queryClient.setQueryData(meKey, nextMe);
    },
  });
  const resend = useMutation({ mutationFn: resendVerification });

  if (!tokenRead || me.isPending) return <AuthCardSkeleton />;
  if (!token || (isApiError(accept.error) && accept.error.code === "invalid_token")) {
    if (accept.isError) storeInvitation(null);
    return (
      <InvalidLink title="Join an organisation">
        Ask the person who invited you for a new invitation. Invitations are valid for 7 days, work
        once, and only for the invited email address.
      </InvalidLink>
    );
  }
  if (accept.isSuccess) {
    return (
      <AuthCard title="Invitation accepted">
        <p className="flex items-start gap-2 text-body-md" role="status">
          <CircleCheckIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-success-text"
          />
          You joined {accept.data.organization.name}. It is now your active organisation.
        </p>
        <Button className="w-full" onClick={() => router.push("/projects")}>
          Go to its projects
        </Button>
      </AuthCard>
    );
  }
  if (!me.data) {
    return (
      <AuthCard
        title="Join an organisation"
        description="Sign in, or create an account, with the email address the invitation was sent to. You come back here afterwards."
      >
        <Button asChild className="w-full">
          <Link href={signInUrl("/invitations/accept")}>Sign in to accept</Link>
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link href="/sign-up">Create an account</Link>
        </Button>
      </AuthCard>
    );
  }
  if (!me.data.user.email_verified) {
    return (
      <AuthCard
        title="Verify your email first"
        description={`Invitations can only be accepted with a verified email address. We sent a link to ${me.data.user.email}; open it, then come back to this page.`}
      >
        <Button
          variant="outline"
          disabled={resend.isPending || resend.isSuccess}
          onClick={() => resend.mutate()}
        >
          {resend.isSuccess ? "Link sent" : resend.isPending ? "Sending" : "Resend link"}
        </Button>
        <SubmitError error={resend.error} />
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title="Join an organisation"
      description={`You are signed in as ${me.data.user.email}. The invitation must have been sent to this address.`}
    >
      <SubmitError error={formError(accept.error, [])} title="Could not accept the invitation" />
      <Button className="w-full" disabled={accept.isPending} onClick={() => accept.mutate(token)}>
        {accept.isPending ? "Accepting" : "Accept invitation"}
      </Button>
    </AuthCard>
  );
}

export function MfaRecoveryScreen({ cancel = false }: { cancel?: boolean }) {
  const fragment = useFragmentToken();
  const [password, setPassword] = useState("");
  const mutation = useMutation({
    mutationFn: (token: string) => recoverMfa(token, cancel ? undefined : password),
    onSuccess: () => setPassword(""),
  });
  const wait = useRetryAfter(mutation.error);
  const title = cancel ? "Cancel two-step recovery" : "Recover two-step verification";
  if (fragment.status === "reading") return <AuthCardSkeleton />;
  if (
    fragment.status === "missing" ||
    (isApiError(mutation.error) && mutation.error.code === "invalid_token")
  ) {
    return (
      <InvalidLink title={title}>
        Contact support if you still need help with your account.
      </InvalidLink>
    );
  }
  if (mutation.isSuccess)
    return (
      <AuthCard title={cancel ? "Recovery cancelled" : "Recovery scheduled"}>
        <p role="status" className="text-body-md">
          {cancel
            ? "Two-step verification remains on."
            : "In 24 hours, two-step verification will turn off and all sessions will end. Check your email for a cancellation link."}
        </p>
        <Button asChild className="w-full">
          <Link href="/sign-in">Back to sign in</Link>
        </Button>
      </AuthCard>
    );
  return (
    <AuthCard
      title={title}
      description={
        cancel
          ? "Keep your authenticator and recovery codes."
          : "Confirm your password to start the 24-hour waiting period. This will remove your authenticator and recovery codes."
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!wait && !mutation.isPending && (cancel || password)) mutation.mutate(fragment.token);
        }}
      >
        {!cancel && (
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
        <SubmitError error={mutation.error} secondsLeft={wait} />
        <Button
          type="submit"
          className="w-full"
          disabled={mutation.isPending || wait > 0 || (!cancel && !password)}
        >
          {mutation.isPending ? "Submitting" : cancel ? "Cancel recovery" : "Confirm recovery"}
        </Button>
      </form>
    </AuthCard>
  );
}

export function CancelDeletionScreen() {
  const fragment = useFragmentToken();
  const mutation = useMutation({ mutationFn: cancelDeletion });
  const wait = useRetryAfter(mutation.error);
  const title = "Cancel account deletion";
  if (fragment.status === "reading") return <AuthCardSkeleton />;
  if (
    fragment.status === "missing" ||
    (isApiError(mutation.error) && mutation.error.code === "invalid_token")
  ) {
    return (
      <InvalidLink title={title}>
        The link expires after seven days and can only be used once.
      </InvalidLink>
    );
  }
  if (mutation.isSuccess)
    return (
      <AuthCard title="Deletion cancelled">
        <p role="status" className="text-body-md">
          Your account and personal workspace have been kept. Sign in again to continue.
        </p>
        <Button asChild className="w-full">
          <Link href="/sign-in">Back to sign in</Link>
        </Button>
      </AuthCard>
    );
  return (
    <AuthCard
      title={title}
      description="Keep your Zoralogic account and personal workspace. Your previous sessions will stay signed out."
    >
      <SubmitError error={mutation.error} secondsLeft={wait} />
      <Button
        className="w-full"
        disabled={mutation.isPending || wait > 0}
        onClick={() => mutation.mutate(fragment.token)}
      >
        {mutation.isPending ? "Cancelling deletion…" : "Keep my account"}
      </Button>
    </AuthCard>
  );
}
