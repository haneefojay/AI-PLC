"use client";

import { useMutation } from "@tanstack/react-query";
import { MailCheckIcon } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Field, SubmitError } from "@/components/forms/form-kit";
import { fieldErrors, formError } from "@/components/forms/field-errors";
import { useRetryAfter } from "@/components/forms/use-countdown";
import { Button } from "@/components/ui/button";
import { register } from "@/lib/api/auth";

import { AuthCard, AuthCardSkeleton } from "./auth-layout";
import { useSignedInRedirect } from "./use-signed-in-redirect";
import { useFragmentToken } from "./use-fragment-token";

const FIELDS = ["display_name", "email", "password"] as const;

/** `/sign-up` (design spec §12.3). Registration never signs the user in (auth.md §7.1). */
export function SignUpScreen() {
  const { checking } = useSignedInRedirect("/projects");
  const fragment = useFragmentToken();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const mutation = useMutation({
    mutationFn: () =>
      register({
        ...(fragment.status === "ready" ? { beta_token: fragment.token } : {}),
        email: email.trim(),
        password,
        display_name: displayName.trim(),
      }),
  });
  const wait = useRetryAfter(mutation.error);
  const errors = fieldErrors(mutation.error);

  if (checking || fragment.status === "reading") return <AuthCardSkeleton />;

  if (mutation.isSuccess) {
    // The same text whether or not the address already had an account (auth.md §6).
    return (
      <AuthCard
        title="Check your email"
        description={
          <>
            If <strong className="font-semibold text-fg">{email.trim()}</strong> can be used for a
            new account, a verification link is on its way. It is valid for 24 hours.
          </>
        }
      >
        <p className="flex items-start gap-2 text-body-md">
          <MailCheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-fg-muted" />
          You can sign in now. Inviting people and, later, starting runs need a verified address.
        </p>
        <Button asChild className="w-full">
          <Link href="/sign-in">Sign in</Link>
        </Button>
      </AuthCard>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!displayName.trim() || !email.trim() || !password || wait > 0) return;
    mutation.mutate();
  };

  return (
    <AuthCard
      title="Create your account"
      description={
        fragment.status === "ready"
          ? "Use the email address on your beta invitation. You will verify it after registration."
          : "Your account comes with a personal organisation for your own projects."
      }
      footer={
        <p className="text-fg-muted">
          Already have an account?{" "}
          <Link href="/sign-in" className="text-primary underline underline-offset-2">
            Sign in
          </Link>
        </p>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <p>
          Review the{" "}
          <Link className="underline" href="/terms">
            terms of use
          </Link>{" "}
          and{" "}
          <Link className="underline" href="/privacy">
            privacy notice
          </Link>{" "}
          before signing up.
        </p>
        <Field
          label="Display name"
          name="display_name"
          autoComplete="name"
          autoFocus
          required
          maxLength={80}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          error={errors.display_name}
          help="Shown to people in your organisations."
        />
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          help="At least 8 characters. Common passwords are refused."
        />
        <SubmitError
          error={formError(mutation.error, FIELDS)}
          secondsLeft={wait}
          title="Could not create the account"
        />
        <Button
          type="submit"
          className="w-full"
          disabled={
            mutation.isPending || wait > 0 || !displayName.trim() || !email.trim() || !password
          }
        >
          {mutation.isPending ? "Creating account" : "Create account"}
        </Button>
      </form>
    </AuthCard>
  );
}
