"use client";

import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Field, SubmitError } from "@/components/forms/form-kit";
import { fieldErrors, formError } from "@/components/forms/field-errors";
import { useRetryAfter } from "@/components/forms/use-countdown";
import { Button } from "@/components/ui/button";
import { requestPasswordReset } from "@/lib/api/auth";

import { AuthCard } from "./auth-layout";

/** `/forgot-password`: the same answer whether or not the address has an account (auth.md §6). */
export function ForgotPasswordScreen() {
  const [email, setEmail] = useState("");
  const mutation = useMutation({ mutationFn: () => requestPasswordReset(email.trim()) });
  const wait = useRetryAfter(mutation.error);
  const errors = fieldErrors(mutation.error);
  const backLink = (
    <Link href="/sign-in" className="text-primary underline-offset-2 hover:underline">
      Back to sign in
    </Link>
  );

  if (mutation.isSuccess) {
    return (
      <AuthCard title="Check your email" footer={backLink}>
        <p className="text-body-md">
          If an account uses <strong className="font-semibold">{email.trim()}</strong>, a reset link
          is on its way. It is valid for 30 minutes.
        </p>
      </AuthCard>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || wait > 0) return;
    mutation.mutate();
  };
  return (
    <AuthCard
      title="Reset your password"
      description="Enter the email address of your account and we will send you a link to set a new password."
      footer={backLink}
    >
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          autoFocus
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
        />
        <SubmitError error={formError(mutation.error, ["email"])} secondsLeft={wait} />
        <Button
          type="submit"
          className="w-full"
          disabled={mutation.isPending || wait > 0 || !email.trim()}
        >
          {mutation.isPending ? "Sending" : "Send reset link"}
        </Button>
      </form>
    </AuthCard>
  );
}
