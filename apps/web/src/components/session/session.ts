"use client";

import type { Me } from "@aiplc/ts-contracts";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";

import { meKey, meQuery, signOutRequest } from "@/lib/api/auth";
import { forgetDraftSyncs } from "@/components/run/draft-registry";
import { clearLocalCopies, purgeOldLocalCopies } from "@/lib/drafts/local-drafts";
import { isProtectedPath, SIGN_IN_PATH, signInUrl } from "@/lib/session/routes";
import { useHydrated } from "@/lib/use-platform";

import { broadcastSession, clearClientState, subscribeSession } from "./client-state";

/**
 * The signed-in user (`GET /v1/me`): `null` when signed out, `undefined` while loading.
 *
 * The page hydrates in parts, so the answer can arrive before a part is hydrated. The server's HTML
 * always shows "loading" (it does not know the user), so each part starts there too.
 */
export function useMe(): { data: Me | null | undefined; isPending: boolean } {
  const { data, isPending } = useQuery(meQuery);
  const hydrated = useHydrated();
  return hydrated ? { data, isPending } : { data: undefined, isPending: true };
}

function currentPathAndQuery(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * Leave the page with a full navigation, so nothing of the previous session survives in memory.
 * Replaced in tests.
 */
export const navigation = {
  assign(url: string) {
    window.location.assign(url);
  },
};

let handlingUnauthorized = false;

/**
 * Any call answered `401 unauthorized` (docs/specs/auth.md §12.1): clear client state, tell the
 * API to clear the stale cookie (so the proxy stops treating the browser as signed in), and send
 * the user to sign in, back to where they were. On a public page, only the state is cleared.
 */
export function handleUnauthorized(queryClient: QueryClient): void {
  if (handlingUnauthorized) return;
  const path = window.location.pathname;
  if (!isProtectedPath(path)) {
    forgetDraftSyncs();
    clearClientState(queryClient);
    queryClient.setQueryData(meKey, null);
    return;
  }
  handlingUnauthorized = true;
  forgetDraftSyncs();
  clearClientState(queryClient);
  void signOutRequest()
    .catch(() => {})
    .finally(() => navigation.assign(signInUrl(currentPathAndQuery(), "expired")));
}

/** For tests: forget that a 401 is being handled. */
export function resetUnauthorizedHandling(): void {
  handlingUnauthorized = false;
}

/**
 * Sign out (docs/specs/auth.md §12.2): revoke on the server, then, whatever the answer, clear
 * client state, tell the other tabs and go to sign-in.
 */
export function useSignOut() {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    try {
      await signOutRequest();
    } catch {
      // Offline or failed: the local state is cleared anyway; the session ends at its timeout.
    }
    handlingUnauthorized = true; // leaving: a late 401 must not redirect elsewhere
    forgetDraftSyncs();
    clearClientState(queryClient);
    await clearLocalCopies(); // sign-out only: an expired session keeps them (auth.md §12.2)
    broadcastSession({ type: "signed-out" });
    navigation.assign(SIGN_IN_PATH);
  }, [queryClient]);
}

/**
 * Follows sign-in and sign-out in the app's other tabs, and treats a protected page whose
 * `GET /v1/me` says "signed out" as an expired session (the proxy only saw a stale cookie).
 */
export function SessionEvents() {
  const queryClient = useQueryClient();
  const signedOut = useMe().data === null;
  useEffect(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: meKey });
    window.addEventListener("zoralogic-policy-required", refresh);
    return () => window.removeEventListener("zoralogic-policy-required", refresh);
  }, [queryClient]);
  useEffect(() => {
    // App start: local draft copies older than seven days are deleted (auth.md §12.2).
    void purgeOldLocalCopies();
  }, []);
  useEffect(() => {
    // window.location, not usePathname: this sits outside any Suspense boundary. A later
    // client navigation is covered by the 401 its own requests get.
    if (signedOut && isProtectedPath(window.location.pathname)) handleUnauthorized(queryClient);
  }, [signedOut, queryClient]);
  useEffect(
    () =>
      subscribeSession((message) => {
        if (message.type === "signed-in") {
          void queryClient.invalidateQueries({ queryKey: meKey });
          return;
        }
        forgetDraftSyncs();
        clearClientState(queryClient);
        void clearLocalCopies(); // the tab that signed out asked first
        if (isProtectedPath(window.location.pathname)) {
          navigation.assign(signInUrl(currentPathAndQuery()));
        } else {
          queryClient.setQueryData(meKey, null);
        }
      }),
    [queryClient],
  );
  return null;
}
