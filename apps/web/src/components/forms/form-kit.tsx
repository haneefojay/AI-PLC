"use client";

import { EyeIcon, EyeOffIcon, InfoIcon, OctagonXIcon, TriangleAlertIcon } from "lucide-react";
import { useId, useState, type ComponentProps, type ReactNode } from "react";

import { ErrorState } from "@/components/domain/error-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

import { formatWait } from "./use-countdown";

export interface FieldProps extends Omit<ComponentProps<typeof Input>, "id"> {
  label: string;
  /** Help under the field, linked with aria-describedby. */
  help?: ReactNode;
  /** The field's error, shown under it in danger text. */
  error?: string | null;
  /** Something at the right of the label row ("Forgot password?"). */
  labelAside?: ReactNode;
}

/** A labelled input with help and an inline error (design spec §12.3). */
export function Field({ label, help, error, labelAside, className, ...props }: FieldProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const describedBy = [help ? helpId : null, error ? errorId : null].filter(Boolean).join(" ");
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {labelAside}
      </div>
      {props.type === "password" ? (
        <PasswordInput
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...props}
        />
      ) : (
        <Input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...props}
        />
      )}
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
      {help ? (
        <p id={helpId} className="text-body-sm text-fg-muted">
          {help}
        </p>
      ) : null}
    </div>
  );
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1 text-body-sm text-danger-text">
      <OctagonXIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/**
 * A password input with a show/hide toggle. Paste and password managers are never blocked
 * (ASVS 5.0 V6.2.6, V6.2.7; auth.md §4).
 */
export function PasswordInput({ className, ...props }: ComponentProps<typeof Input>) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={shown ? "text" : "password"} className={cn("pr-16", className)} />
      <Button
        variant="ghost"
        size="xs"
        className="absolute top-1 right-1"
        aria-pressed={shown}
        aria-label={shown ? "Hide password" : "Show password"}
        onClick={() => setShown((s) => !s)}
      >
        {shown ? <EyeOffIcon aria-hidden="true" /> : <EyeIcon aria-hidden="true" />}
        {shown ? "Hide" : "Show"}
      </Button>
    </div>
  );
}

/** A form-level message with its icon; `role=alert` so it is announced when it appears. */
export function FormAlert({
  tone,
  children,
  className,
}: {
  tone: "danger" | "warning" | "action" | "neutral";
  children: ReactNode;
  className?: string;
}) {
  const Icon = tone === "danger" ? OctagonXIcon : tone === "warning" ? TriangleAlertIcon : InfoIcon;
  return (
    <div
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-sm border p-2.5 text-body-md",
        tone === "danger" && "border-danger-border bg-danger-surface text-fg",
        tone === "warning" && "border-warning-border bg-warning-surface text-fg",
        tone === "action" && "border-action-border bg-action-surface text-fg",
        tone === "neutral" && "border-border bg-sunken text-fg",
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-4 shrink-0",
          tone === "danger" && "text-danger-text",
          tone === "warning" && "text-warning-text",
          tone === "action" && "text-action-text",
          tone === "neutral" && "text-fg-muted",
        )}
      />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Codes whose API message is the whole story: shown as a plain form alert, not ErrorState. */
const PLAIN_CODES = new Set([
  "invalid_credentials",
  "invalid_token",
  "conflict",
  "forbidden",
  "email_not_verified",
  "not_found",
  "validation_error",
]);

/**
 * The message for a failed form submission: `429` with its wait, the API's own message for the
 * expected refusals, and ErrorState (code and request id) for everything unexpected.
 */
export function SubmitError({
  error,
  secondsLeft,
  title = "That did not work",
}: {
  error: unknown;
  /** Seconds left of a `429` wait (from useCountdown). */
  secondsLeft?: number;
  title?: string;
}) {
  if (!error) return null;
  if (isApiError(error) && error.code === "rate_limited") {
    return (
      <FormAlert tone="warning">
        {secondsLeft && secondsLeft > 0
          ? `Too many attempts. Try again in ${formatWait(secondsLeft)}.`
          : "Too many attempts. You can try again now."}
      </FormAlert>
    );
  }
  if (isApiError(error) && PLAIN_CODES.has(error.code)) {
    return <FormAlert tone="danger">{error.message}</FormAlert>;
  }
  return <ErrorState title={title} error={error} />;
}
