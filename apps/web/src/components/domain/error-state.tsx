"use client";

import { CheckIcon, CopyIcon, OctagonXIcon, RotateCwIcon, WifiOffIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ApiError, isApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

export interface ErrorStateProps {
  /** What failed, in the user's terms: "Could not load plants". */
  title: string;
  /** The error from a query or mutation; ApiError details are shown when present. */
  error: unknown;
  /** Offered only when the error is retryable. */
  onRetry?: () => void;
  /** Disable the retry button while a retry is in flight. */
  retrying?: boolean;
  className?: string;
}

function toApiError(error: unknown): ApiError {
  if (isApiError(error)) return error;
  return new ApiError({
    code: "client_error",
    message: "Something went wrong in the browser. Reload the page; if it persists, report it.",
    status: null,
    retryable: false,
    requestId: null,
    cause: error,
  });
}

/**
 * The canonical error view: what happened, what to do, and the request id that lets support find
 * the request in the API logs (api-conventions §2). Retry appears only for retryable errors.
 */
export function ErrorState({
  title,
  error,
  onRetry,
  retrying = false,
  className,
}: ErrorStateProps) {
  const apiError = toApiError(error);
  const offline = apiError.code === "network_error";
  const Icon = offline ? WifiOffIcon : OctagonXIcon;

  return (
    <div
      role="alert"
      data-slot="error-state"
      data-code={apiError.code}
      className={cn(
        "flex max-w-xl flex-col items-start gap-2 rounded border border-danger-border bg-danger-surface p-3",
        className,
      )}
    >
      <p className="flex items-center gap-1.5 text-title-sm text-danger-text">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {title}
      </p>
      <p className="text-body-md text-fg">{apiError.message}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-body-sm text-fg-muted">
        <dt>Code</dt>
        <dd className="font-mono text-code-sm text-fg">
          {apiError.code}
          {apiError.status !== null ? ` (HTTP ${apiError.status})` : ""}
        </dd>
        {apiError.requestId ? (
          <>
            <dt>Request ID</dt>
            <dd className="flex items-center gap-1">
              <code className="font-mono text-code-sm break-all text-fg">{apiError.requestId}</code>
              <CopyButton value={apiError.requestId} />
            </dd>
          </>
        ) : null}
      </dl>
      {apiError.retryable && onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
          <RotateCwIcon aria-hidden="true" className={cn(retrying && "animate-spin")} />
          {retrying ? "Retrying" : "Retry"}
        </Button>
      ) : null}
    </div>
  );
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={copied ? "Request ID copied" : "Copy request ID"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard blocked: the id stays selectable as text.
        }
      }}
    >
      {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
    </Button>
  );
}
