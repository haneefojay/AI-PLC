"use client";

import type { SessionInfo } from "@aiplc/ts-contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ErrorState } from "@/components/domain/error-state";
import { SubmitError } from "@/components/forms/form-kit";
import { useSignOut } from "@/components/session/session";
import { isStepUpCancelled, useStepUp } from "@/components/session/step-up";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { revokeOtherSessions, revokeSession, sessionsQuery } from "@/lib/api/auth";
import { isApiError } from "@/lib/api/errors";
import { formatDateTime, relativeTime, useNowMinute } from "@/lib/time";

import { SettingsSection } from "./settings-layout";
import { describeUserAgent } from "./user-agent";

/**
 * Active sessions (auth.md §7.5, design spec §12.8). Ending another session needs a recent
 * step-up; ending this one is the same as signing out.
 */
export function SessionsSection() {
  const query = useQuery(sessionsQuery);
  const stepUp = useStepUp();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey });
  const others = useMutation({
    mutationFn: () => stepUp(revokeOtherSessions),
    onSuccess: () => {
      void refresh();
      toast("Your other sessions were signed out.");
    },
  });
  const sessions = query.data?.items ?? [];
  const hasOthers = sessions.some((s) => !s.current);
  const othersError = isStepUpCancelled(others.error) ? null : others.error;

  let body;
  if (query.isPending) {
    body = (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading sessions">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
      </div>
    );
  } else if (query.isError) {
    body = (
      <ErrorState
        title="Could not load your sessions"
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  } else {
    body = (
      <Table aria-label="Active sessions">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Device</TableHead>
            <TableHead className="w-36">IP address</TableHead>
            <TableHead className="w-32">Last active</TableHead>
            <TableHead className="w-36">Signed out after</TableHead>
            <TableHead className="w-24">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sessions.map((session) => (
            <SessionRow key={session.id} session={session} onRevoked={refresh} />
          ))}
        </TableBody>
      </Table>
    );
  }

  return (
    <SettingsSection
      id="sessions"
      title="Sessions"
      description="Where your account is signed in. A session ends after 24 hours without activity, and 14 days after sign-in at the latest."
      actions={
        hasOthers ? (
          <Button
            variant="outline"
            size="xs"
            disabled={others.isPending}
            onClick={() => others.mutate()}
          >
            {others.isPending ? "Signing out" : "Sign out all other sessions"}
          </Button>
        ) : null
      }
    >
      {body}
      <SubmitError error={othersError} />
    </SettingsSection>
  );
}

function SessionRow({ session, onRevoked }: { session: SessionInfo; onRevoked: () => void }) {
  const now = useNowMinute();
  const stepUp = useStepUp();
  const signOut = useSignOut();
  const device = describeUserAgent(session.user_agent);
  const revoke = useMutation({
    mutationFn: () => stepUp(() => revokeSession(session.id)),
    onSuccess: onRevoked,
    onError: (error) => {
      if (isStepUpCancelled(error)) return;
      toast.error("Could not sign out that session", {
        description: isApiError(error) ? error.message : undefined,
      });
    },
  });
  const ends =
    Date.parse(session.idle_expires_at) < Date.parse(session.absolute_expires_at)
      ? session.idle_expires_at
      : session.absolute_expires_at;
  return (
    <TableRow data-session={session.id}>
      <TableCell className="py-2">
        <span title={session.user_agent ?? undefined}>{device}</span>
        {session.current ? (
          <Badge variant="outline" className="ml-2">
            This session
          </Badge>
        ) : null}
        <div className="text-body-sm text-fg-muted">
          Signed in {formatDateTime(session.created_at)}
        </div>
      </TableCell>
      <TableCell className="py-2 font-mono text-code-md">{session.ip_address ?? "—"}</TableCell>
      <TableCell className="py-2 text-body-sm">
        <time dateTime={session.last_seen_at} title={formatDateTime(session.last_seen_at)}>
          {relativeTime(session.last_seen_at, now)}
        </time>
      </TableCell>
      <TableCell className="py-2 text-body-sm">
        <time dateTime={ends}>{formatDateTime(ends)}</time>
      </TableCell>
      <TableCell className="py-1.5 text-right">
        <Button
          variant="outline"
          size="xs"
          disabled={revoke.isPending}
          aria-label={session.current ? "Sign out this session" : `Sign out ${device}`}
          onClick={() => (session.current ? void signOut() : revoke.mutate())}
        >
          Sign out
        </Button>
      </TableCell>
    </TableRow>
  );
}
