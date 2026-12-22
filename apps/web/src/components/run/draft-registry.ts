import type { DraftSync } from "./draft-sync";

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

/** The session ended: stop every pending save and forget the text (auth.md §12). */
export function forgetDraftSyncs(): void {
  for (const sync of drafts.values()) sync.dispose();
  drafts.clear();
}
