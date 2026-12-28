import type { QueryClient } from "@tanstack/react-query";

import {
  clearPlaygroundStorage,
  PLAYGROUND_STORAGE_KEY,
} from "@/components/playground/playground-store";
import { WORKSPACE_LAYOUT_STORAGE_KEY } from "@/components/shell/use-workspace-layout";

/**
 * What the browser keeps of a signed-in user, and what sign-out clears (docs/specs/auth.md
 * §12.2). Cleared: every server response held in the query cache, the playground's documents and
 * drafts, and a pending invitation token. Kept: preferences with no user content.
 *
 * The workspace's local draft copies (IndexedDB `zoralogic-drafts`) are cleared by sign-out only
 * (`clearLocalCopies`); an expired session keeps them for the same user for seven days.
 */

/** A pending invitation token, kept in this tab across sign-in only (design spec §12.4). */
export const INVITATION_TOKEN_KEY = "zoralogic-invitation-token";

/** localStorage keys that may stay after sign-out (no user content). */
export const TOUR_KEY = "zoralogic-tour";
export const KEPT_LOCAL_STORAGE_KEYS = [
  TOUR_KEY,
  "zoralogic-theme",
  "zoralogic-compile-when-paused",
  "zoralogic-autosave",
  WORKSPACE_LAYOUT_STORAGE_KEY,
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

interface Envelope {
  from: string;
  message: SessionMessage;
}

/**
 * This tab's id. Every BroadcastChannel object hears the others, including those in the same
 * tab, so a tab must ignore what it sent itself (or its own listener would act on its sign-out).
 */
const TAB_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;

/** Tell the app's other tabs that this one signed out (or in), so they clear or reload. */
export function broadcastSession(message: SessionMessage): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(SESSION_CHANNEL);
  channel.postMessage({ from: TAB_ID, message } satisfies Envelope);
  channel.close();
}

/** Messages from the app's other tabs (never this one's own). */
export function subscribeSession(onMessage: (message: SessionMessage) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(SESSION_CHANNEL);
  channel.onmessage = (event: MessageEvent<Envelope>) => {
    if (event.data?.from !== TAB_ID) onMessage(event.data.message);
  };
  return () => channel.close();
}
