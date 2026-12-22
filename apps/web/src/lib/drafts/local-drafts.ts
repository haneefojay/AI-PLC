/**
 * The workspace's local recovery copies of program drafts (docs/design/spec.md §13.5,
 * docs/specs/auth.md §12.2), kept in IndexedDB `zoralogic-drafts`.
 *
 * One copy per user per project, written on every change whatever the Autosave setting, so a
 * crash, a power cut or a dismissed warning loses nothing. A copy is tagged with its user id and is
 * only ever read back for that user. Sign-out clears every copy; session expiry keeps them, and
 * copies older than seven days are deleted when the app starts.
 *
 * Storage can be missing or blocked (private windows, server rendering): every function then
 * behaves as if nothing were stored, and never throws.
 */

export const DRAFTS_DATABASE = "zoralogic-drafts";
const STORE = "copies";
const VERSION = 1;

/** How long a copy is kept after it was last written (auth.md §12.2). */
export const LOCAL_COPY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface LocalDraftCopy {
  userId: string;
  projectId: string;
  source: string;
  /** The version the editor's text started from, or null. */
  baseProgramId: string | null;
  /** The server draft's revision this copy was edited from (0: none). */
  serverRevision: number;
  /** True when the server already holds exactly this text (draft or version). */
  synced: boolean;
  /** When the copy was written, in ms since the epoch. */
  savedAt: number;
}

interface StoredCopy extends LocalDraftCopy {
  key: string;
}

function copyKey(userId: string, projectId: string): string {
  return `${userId}/${projectId}`;
}

let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (opening) return opening;
  opening = new Promise<IDBDatabase | null>((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      request = indexedDB.open(DRAFTS_DATABASE, VERSION);
    } catch {
      return resolve(null);
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "key" });
        store.createIndex("userId", "userId");
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Another tab upgrading or deleting the database: let it, and open again next time.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  const attempt = opening;
  void attempt.then((db) => {
    if (db === null && opening === attempt) opening = null; // try again later
  });
  return attempt;
}

/** Run one request in a transaction; resolves with its result, or `fallback` on any failure. */
async function run<T>(
  mode: IDBTransactionMode,
  fallback: T,
  body: (store: IDBObjectStore) => IDBRequest | void,
  read?: (request: IDBRequest) => T,
): Promise<T> {
  const db = await open();
  if (!db) return fallback;
  return new Promise<T>((resolve) => {
    let result = fallback;
    try {
      const tx = db.transaction(STORE, mode);
      const request = body(tx.objectStore(STORE));
      if (request && read) request.onsuccess = () => (result = read(request));
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => resolve(fallback);
      tx.onabort = () => resolve(fallback);
    } catch {
      resolve(fallback);
    }
  });
}

function strip(stored: StoredCopy | undefined): LocalDraftCopy | null {
  if (!stored) return null;
  const { key: _key, ...copy } = stored;
  return copy;
}

/** This user's copy for this project, or null. */
export function readLocalCopy(userId: string, projectId: string): Promise<LocalDraftCopy | null> {
  return run(
    "readonly",
    null,
    (store) => store.get(copyKey(userId, projectId)),
    (request) => strip(request.result as StoredCopy | undefined),
  );
}

/** Write (replace) a copy. Resolves `false` when storage is unavailable. */
export function writeLocalCopy(copy: LocalDraftCopy): Promise<boolean> {
  const stored: StoredCopy = { ...copy, key: copyKey(copy.userId, copy.projectId) };
  return run(
    "readwrite",
    false,
    (store) => store.put(stored),
    () => true,
  );
}

export function removeLocalCopy(userId: string, projectId: string): Promise<void> {
  return run("readwrite", undefined, (store) => {
    store.delete(copyKey(userId, projectId));
  });
}

/** Every stored copy (all users): for sign-out's question and the purge. */
export function listLocalCopies(): Promise<LocalDraftCopy[]> {
  return run(
    "readonly",
    [] as LocalDraftCopy[],
    (store) => store.getAll(),
    (request) => (request.result as StoredCopy[]).map((c) => strip(c)!),
  );
}

/** True when a copy holds changes the server does not have (sign-out asks first). */
export async function hasUnsyncedLocalCopies(): Promise<boolean> {
  return (await listLocalCopies()).some((copy) => !copy.synced);
}

/** Sign-out: remove every copy (auth.md §12.2). */
export function clearLocalCopies(): Promise<void> {
  return run("readwrite", undefined, (store) => {
    store.clear();
  });
}

/** App start: delete copies last written more than seven days ago. */
export async function purgeOldLocalCopies(now: number = Date.now()): Promise<number> {
  const stale = (await listLocalCopies()).filter((c) => now - c.savedAt > LOCAL_COPY_MAX_AGE_MS);
  if (!stale.length) return 0;
  await run("readwrite", undefined, (store) => {
    for (const copy of stale) store.delete(copyKey(copy.userId, copy.projectId));
  });
  return stale.length;
}

/** For tests: forget the open connection (fake-indexeddb is replaced between tests). */
export function resetLocalDraftsForTests(): void {
  opening = null;
}
