import {
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useRetryAfter } from "@/components/forms/use-countdown";
import { meKey, reauthenticate, meQuery } from "@/lib/api/auth";
import { isApiError } from "@/lib/api/errors";
import { useOnlineStatus } from "@/lib/use-online-status";
import { handleUnauthorized } from "@/components/session/session";
import { message, Operator, muted } from "./shared";

interface VerifyProps {
  write: boolean;
  cancel: () => void;
  verified: () => void;
  operatorId: string;
}
export function MfaVerifyDialog({ write, cancel, verified, operatorId }: VerifyProps) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector("input")?.focus();
  }, []);
  const [recovery, choose] = useState(false);
  const [error, setError] = useState<unknown>();
  const [pending, setPending] = useState(false);
  const wait = useRetryAfter(error);
  const online = useOnlineStatus();
  const cache = useQueryClient();
  return (
    <form
      ref={form}
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending || wait || !online) return;
        const code = String(new FormData(e.currentTarget).get("code")).trim();
        if (!code) return;
        setPending(true);
        try {
          await reauthenticate({ code });
          const current = await cache.fetchQuery({ ...meQuery, staleTime: 0 });
          if (!current) {
            handleUnauthorized(cache);
            return;
          }
          if (current.user.id !== operatorId || !current.platform_role) {
            cancel();
            return;
          }
          // Escape, navigation or a session change may have dismissed the challenge.
          if (form.current?.isConnected) verified();
        } catch (err) {
          setError(err);
          setPending(false);
        }
      }}
    >
      <DialogTitle>Confirm it’s you</DialogTitle>
      <DialogDescription>
        {write
          ? "Enter an authenticator code to continue. This verifies writes for 10 minutes."
          : "Verify access for 30 minutes. A recovery code works once and permits reads only."}
      </DialogDescription>
      <label className="grid gap-1">
        {recovery ? "Recovery code" : "Authenticator code"}
        <Input
          key={String(recovery)}
          name="code"
          autoComplete="one-time-code"
          required
          inputMode={recovery ? "text" : "numeric"}
          pattern={recovery ? undefined : "[0-9]{6}"}
        />
      </label>
      {!write && (
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            choose(!recovery);
            setError(null);
          }}
        >
          {recovery ? "Use your authenticator app" : "Use a recovery code"}
        </Button>
      )}
      {!!error && <p role="alert">{message(error)}</p>}
      <DialogFooter>
        <Button variant="outline" disabled={pending} onClick={cancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || !!wait || !online}>
          {wait
            ? "Retry in " + wait + " s"
            : pending
              ? "Verifying…"
              : write
                ? "Verify and continue"
                : "Verify"}
        </Button>
      </DialogFooter>
    </form>
  );
}
type Action = {
  label: string;
  target: string;
  effect: string;
  dangerous?: boolean;
  support?: boolean;
  shortLabel?: string;
  confirmation?: string;
  fields?: ReactNode;
  escapeRef?: Ref<(event: KeyboardEvent) => void>;
  execute: (reason: string, form: FormData) => Promise<unknown>;
};
export function StaffActionDialog(action: Action) {
  const { administrator, canWrite, scope } = useContext(Operator);
  const [open, setOpen] = useState(false);
  const online = useOnlineStatus();
  if (!canWrite || (!administrator && !action.support)) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          disabled={!online}
          aria-label={action.shortLabel ? action.label : undefined}
          variant="outline"
          className={action.dangerous ? "text-danger-text" : ""}
        >
          {action.shortLabel ?? action.label}
        </Button>
      </DialogTrigger>
      {open && (
        <ActionForm
          key={action.target + action.label}
          action={action}
          close={() => setOpen(false)}
          scope={scope}
        />
      )}
    </Dialog>
  );
}
function ActionForm({
  action,
  close,
  scope,
}: {
  action: Action;
  close: () => void;
  scope: string;
}) {
  const [error, setError] = useState<unknown>();
  const [invalid, setInvalid] = useState("");
  const [reason, setReason] = useState("");
  const [verify, setVerify] = useState<FormData>();
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const wait = useRetryAfter(error);
  const cancel = useRef<HTMLButtonElement>(null);
  const cache = useQueryClient();
  const online = useOnlineStatus();
  function handleEscape(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (!busy) close();
  }
  useImperativeHandle(action.escapeRef, () => handleEscape);

  async function run(data: FormData, retried = false) {
    if (busy || !online || uncertain || wait) return;
    setBusy(true);
    setError(null);
    setVerify(undefined);
    try {
      await action.execute(reason.trim(), data);
      close();
      toast.success(action.label + " · Done");
      void cache.invalidateQueries({ queryKey: ["admin", scope] });
    } catch (err) {
      if (isApiError(err)) {
        if (!retried && (err.code === "totp_required" || err.code === "mfa_required")) {
          setVerify(data);
          return;
        }
        if (err.code === "unauthorized") {
          handleUnauthorized(cache);
          return;
        }
        if (err.status === 403 || err.status === 404)
          void cache.invalidateQueries({ queryKey: meKey });
        if (err.status === 409) void cache.invalidateQueries({ queryKey: ["admin", scope] });
        if (!err.status || err.status >= 500) setUncertain(true);
      }
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent
      className="max-h-[90dvh] overflow-auto sm:max-w-[460px]"
      showCloseButton={false}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        cancel.current?.focus();
      }}
      onEscapeKeyDown={handleEscape}
      onInteractOutside={(e) => e.preventDefault()}
    >
      {verify ? (
        <MfaVerifyDialog
          write
          operatorId={scope}
          cancel={close}
          verified={() => void run(verify, true)}
        />
      ) : null}
      <form
        hidden={!!verify}
        className={verify ? "hidden" : "grid gap-4"}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          if (!reason.trim()) {
            setInvalid("Enter a reason for this action.");
            return;
          }
          if (action.confirmation && data.get("confirmation") !== action.confirmation) {
            setInvalid("Type the confirmation exactly as shown.");
            return;
          }
          setInvalid("");
          void run(data);
        }}
      >
        {!verify && (
          <>
            <DialogTitle className={action.dangerous ? "text-danger-text" : ""}>
              {action.label}
            </DialogTitle>
            <DialogDescription className="rounded-sm bg-sunken p-3 text-fg">
              <strong className="mb-1 block wrap-anywhere">{action.target}</strong>
              {action.effect}
            </DialogDescription>
          </>
        )}
        {action.fields}
        <div>
          <label className="grid gap-1">
            Reason (required)
            <Textarea
              aria-describedby="reason-hint"
              name="reason"
              maxLength={200}
              value={reason}
              disabled={busy}
              onChange={(e) => {
                setReason(e.target.value);
                setInvalid("");
              }}
            />
          </label>
          <p id="reason-hint" className={muted}>
            {reason.length} / 200 · Recorded in the audit log. Leave out passwords and codes.
          </p>
        </div>
        {action.confirmation && (
          <label>
            Type <code>{action.confirmation}</code> to confirm
            <Input
              disabled={busy}
              name="confirmation"
              autoComplete="off"
              spellCheck={false}
              onChange={() => setInvalid("")}
            />
          </label>
        )}
        {(!!error || invalid || !online) && (
          <p role="alert" className="text-danger-text">
            {uncertain
              ? "The result is unknown. Check the current state and audit log before trying again."
              : !online
                ? "Disconnected. Reconnect to continue."
                : invalid || message(error)}
          </p>
        )}
        <DialogFooter>
          <Button ref={cancel} variant="outline" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={action.dangerous ? "destructive" : "default"}
            disabled={busy || !!wait || !online || uncertain}
          >
            {wait ? "Retry in " + wait + " s" : busy ? "Submitting…" : action.label}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
