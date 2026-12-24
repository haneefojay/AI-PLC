"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { Field, SubmitError } from "@/components/forms/form-kit";
import { useRetryAfter } from "@/components/forms/use-countdown";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { meKey, reauthenticate } from "@/lib/api/auth";
import { isApiError } from "@/lib/api/errors";

import { useMe } from "./session";

/** Thrown into the action's caller when the user closes the step-up dialog. Show nothing. */
export class StepUpCancelled extends Error {
  override readonly name = "StepUpCancelled";
  constructor() {
    super("Confirmation cancelled.");
  }
}

export function isStepUpCancelled(error: unknown): error is StepUpCancelled {
  return error instanceof StepUpCancelled;
}

type RunWithStepUp = <T>(action: () => Promise<T>) => Promise<T>;

const StepUpContext = createContext<RunWithStepUp | null>(null);

/**
 * Runs an action; if the API answers `403 reauthentication_required` (auth.md §7.4), asks for the
 * password or a TOTP code, calls `reauthenticate` and runs the action once more (design spec
 * §12.10). `403 mfa_required` asks for a code only: no password proves the second factor. A second failure goes to the caller like any other error.
 */
export function useStepUp(): RunWithStepUp {
  const run = useContext(StepUpContext);
  if (!run) throw new Error("useStepUp must be used inside StepUpProvider");
  return run;
}

interface Pending {
  /** The action needs the second factor itself. */
  codeOnly: boolean;
  resolve: () => void;
  reject: (error: unknown) => void;
}

export function StepUpProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);

  const run = useCallback<RunWithStepUp>(async (action) => {
    try {
      return await action();
    } catch (error) {
      const code = isApiError(error) ? error.code : null;
      if (code !== "reauthentication_required" && code !== "mfa_required") throw error;
      await new Promise<void>((resolve, reject) => {
        const next = { codeOnly: code === "mfa_required", resolve, reject };
        pendingRef.current = next;
        setPending(next);
      });
      return action();
    }
  }, []);

  const settle = (confirmed: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    if (!current) return;
    if (confirmed) current.resolve();
    else current.reject(new StepUpCancelled());
  };

  return (
    <StepUpContext.Provider value={run}>
      {children}
      <StepUpDialog
        open={pending !== null}
        codeOnly={pending?.codeOnly ?? false}
        onConfirmed={() => settle(true)}
        onCancel={() => settle(false)}
      />
    </StepUpContext.Provider>
  );
}

function StepUpDialog({
  open,
  codeOnly,
  onConfirmed,
  onCancel,
}: {
  open: boolean;
  codeOnly: boolean;
  onConfirmed: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onCancel())}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        {open ? (
          <StepUpForm codeOnly={codeOnly} onConfirmed={onConfirmed} onCancel={onCancel} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

type Method = "code" | "password" | "recovery";

const EXPLAIN: Record<Method, string> = {
  code: "For your security, enter a code from your authenticator app to continue. This lasts 10 minutes.",
  password: "For your security, enter your password to continue. This lasts 10 minutes.",
  recovery: "Enter one of your recovery codes. Each works once.",
};

function StepUpForm({
  codeOnly,
  onConfirmed,
  onCancel,
}: {
  codeOnly: boolean;
  onConfirmed: () => void;
  onCancel: () => void;
}) {
  const me = useMe().data;
  const mfa = me?.user.mfa_enabled ?? false;
  const [method, setMethod] = useState<Method>(mfa || codeOnly ? "code" : "password");
  const [value, setValue] = useState("");
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () =>
      reauthenticate(method === "password" ? { password: value } : { code: value.trim() }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: meKey });
      onConfirmed();
    },
  });
  const wait = useRetryAfter(mutation.error);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!value || wait > 0) return;
    mutation.mutate();
  };

  return (
    <form onSubmit={submit} className="grid gap-3" noValidate>
      <DialogHeader>
        <DialogTitle>Confirm it&apos;s you</DialogTitle>
        <DialogDescription>
          {codeOnly && method === "code"
            ? "This needs a code from your authenticator app, not your password. It lasts 10 minutes."
            : EXPLAIN[method]}
        </DialogDescription>
      </DialogHeader>
      {method === "code" ? (
        <Field
          key="code"
          label="Authentication code"
          name="code"
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={6}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      ) : method === "recovery" ? (
        <Field
          key="recovery"
          label="Recovery code"
          name="recovery"
          autoComplete="off"
          spellCheck={false}
          maxLength={20}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      ) : (
        <Field
          key="password"
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}
      {mfa || codeOnly ? (
        <Button
          variant="link"
          size="xs"
          className="justify-self-start px-0"
          onClick={() => {
            setMethod((m) => (m !== "code" ? "code" : codeOnly ? "recovery" : "password"));
            setValue("");
            mutation.reset();
          }}
        >
          {method !== "code"
            ? "Use an authentication code instead"
            : codeOnly
              ? "Use a recovery code instead"
              : "Use your password instead"}
        </Button>
      ) : null}
      <SubmitError error={mutation.error} secondsLeft={wait} />
      <DialogFooter>
        {/* The safe choice comes first and has the initial focus (MASTER.md §6). */}
        <Button variant="outline" onClick={onCancel} autoFocus>
          Cancel
        </Button>
        <Button type="submit" disabled={!value || mutation.isPending || wait > 0}>
          {mutation.isPending ? "Confirming" : "Confirm"}
        </Button>
      </DialogFooter>
    </form>
  );
}
