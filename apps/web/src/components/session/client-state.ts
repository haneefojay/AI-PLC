import type { QueryClient } from "@tanstack/react-query";

import {
  clearPlaygroundStorage,
  PLAYGROUND_STORAGE_KEY,
} from "@/components/playground/playground-store";

/**
 * What the browser keeps of a signed-in user, and what sign-out clears (docs/specs/auth.md
 * §12.2). Cleared: every server response held in the query cache, the playground's documents and
 * drafts, and a pending invitation token. Kept: preferences with no user content.
 */

/** A pending invitation token, kept in this tab across sign-in only (design spec §12.4). */
export const INVITATION_TOKEN_KEY = "zoralogic-invitation-token";

/** localStorage keys that may stay after sign-out (no user content). */
export const KEPT_LOCAL_STORAGE_KEYS = [
  "zoralogic-theme",
  "zoralogic-compile-when-paused",
] as const;

/** localStorage keys that hold user content and are removed on sign-out. */
export const CLEARED_LOCAL_STORAGE_KEYS = [PLAYGROUND_STORAGE_KEY] as const;

export function clearClientState(queryClient?: QueryClient): void {
  queryClient?.cancelQueries();
  queryClient?.clear();
  clearPlaygroundStorage();
  try {
    sessionStorage.removeItem(INVITATION_TOKEN_KEY);
  } catch {
    // Storage blocked: nothing was stored.
  }
}

// --- other tabs -----------------------------------------------------------------------------

export const SESSION_CHANNEL = "zoralogic-session";

export type SessionMessage = { type: "signed-out" } | { type: "signed-in" };

/** Tell the app's other tabs that this one signed out (or in), so they clear or reload. */
export function broadcastSession(message: SessionMessage): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(SESSION_CHANNEL);
  channel.postMessage(message);
  channel.close();
}

export function subscribeSession(onMessage: (message: SessionMessage) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(SESSION_CHANNEL);
  channel.onmessage = (event: MessageEvent<SessionMessage>) => onMessage(event.data);
  return () => channel.close();
}
