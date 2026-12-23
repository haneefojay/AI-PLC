import type { SpecSync } from "@/components/agent/spec-sync";

import type { DraftSync } from "./draft-sync";
import type { LadderEditStore } from "./use-ladder-edits";

/**
 * One `DraftSync` per user and project, for as long as the app is open. The workspace and the run
 * route are separate pages but edit and run the same draft, so an edit not sent yet (Autosave off,
 * or typed a moment ago) is still there, and is what "Run your draft" runs, on either of them.
 */
const drafts = new Map<string, DraftSync>();

export function sharedDraftSync(
  userId: string,
  projectId: string,
  create: () => DraftSync,
): DraftSync {
  const key = `${userId}/${projectId}`;
  let sync = drafts.get(key);
  if (!sync) {
    sync = create();
    drafts.set(key, sync);
  }
  return sync;
}

/** The same for the spec draft (design spec §14.3): the workspace and the run route share it. */
const specs = new Map<string, SpecSync>();

export function sharedSpecSync(
  userId: string,
  projectId: string,
  create: () => SpecSync,
): SpecSync {
  const key = `${userId}/${projectId}`;
  let sync = specs.get(key);
  if (!sync) {
    sync = create();
    specs.set(key, sync);
  }
  return sync;
}

/** Unsaved ladder edits (design spec §15.6): the workspace and the run route share them. */
const ladders = new Map<string, LadderEditStore>();

export function sharedLadderEdits(
  userId: string,
  projectId: string,
  create: () => LadderEditStore,
): LadderEditStore {
  const key = `${userId}/${projectId}`;
  let store = ladders.get(key);
  if (!store) {
    store = create();
    ladders.set(key, store);
  }
  return store;
}

/** The session ended: stop every pending save and forget the text (auth.md §12). */
export function forgetDraftSyncs(): void {
  for (const sync of drafts.values()) sync.dispose();
  drafts.clear();
  for (const sync of specs.values()) sync.dispose();
  specs.clear();
  for (const store of ladders.values()) store.set(null);
  ladders.clear();
}
