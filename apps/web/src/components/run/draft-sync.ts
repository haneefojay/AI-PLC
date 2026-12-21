import type { ProgramDraft } from "@aiplc/ts-contracts";

import { ApiError, isApiError } from "@/lib/api/errors";
import type { LocalDraftCopy } from "@/lib/drafts/local-drafts";

/**
 * Keeps the workspace editor's text in step with the server draft (docs/specs/runs.md §1a) and the
 * local recovery copy (docs/design/spec.md §13.5).
 *
 * - Every change is written to the local copy, whatever the Autosave setting.
 * - Autosave on: about one second after typing stops, the draft is `PUT` with the revision last
 *   seen. One request at a time; a newer edit waits for it.
 * - Autosave off: nothing is sent until the engineer saves a version or runs (`flush`).
 * - A stale revision (`409` with the server's copy) pauses saving until the engineer chooses:
 *   nothing is ever overwritten without that choice.
 *
 * No React here: `useProgramDraft` subscribes to it.
 */

export const AUTOSAVE_DELAY_MS = 1000;
/** Wait before retrying after a network failure or `429` with no Retry-After. */
export const RETRY_DELAY_MS = 5000;

export type DraftSyncState =
  /** The server holds exactly what the editor shows (a draft, or the base version). */
  | { kind: "saved"; at: string | null }
  /** Autosave is on and a save is waiting or on its way. */
  | { kind: "saving" }
  /** Autosave is off: the changes are only in this browser. */
  | { kind: "local" }
  /** The last save could not reach the API; it is retried. */
  | { kind: "offline" }
  /** The server draft changed elsewhere; `theirs` is null when it was discarded there. */
  | { kind: "conflict"; theirs: ProgramDraft | null }
  /** The API refused the draft (too large, archived project, invalid base): its message. */
  | { kind: "refused"; message: string };

export interface DraftSnapshot {
  status: "loading" | "ready" | "error";
  error: ApiError | null;
  /** What the editor shows. */
  source: string;
  baseProgramId: string | null;
  /** The server draft's revision this editor builds on (0: there is none). */
  revision: number;
  /** When the server draft was last written (ISO), or null. */
  savedAt: string | null;
  sync: DraftSyncState;
  /** A newer copy found in this browser on load, offered back (§13.5); null when none. */
  recovery: LocalDraftCopy | null;
  /** True when something exists only in this browser (the `beforeunload` guard). */
  unsynced: boolean;
}

export interface DraftApi {
  get(): Promise<ProgramDraft | null>;
  put(body: {
    source: string;
    base_program_id: string | null;
    revision: number;
  }): Promise<ProgramDraft>;
  remove(revision: number): Promise<void>;
}

export interface DraftLocalStore {
  read(): Promise<LocalDraftCopy | null>;
  write(copy: Omit<LocalDraftCopy, "userId" | "projectId">): Promise<unknown>;
}

export interface DraftSyncOptions {
  api: DraftApi;
  local: DraftLocalStore;
  autosave: boolean;
  /** An archived project: the draft can be read but not changed. */
  readOnly?: boolean;
  /** A `401` from a draft call: run the expired-session flow (auth.md §12.1). */
  onUnauthorized?: () => void;
  now?: () => number;
}

/** The version the editor falls back to when there is no server draft. */
export interface BaseVersion {
  id: string;
  source: string;
}

type Listener = () => void;

const LOADING: DraftSnapshot = {
  status: "loading",
  error: null,
  source: "",
  baseProgramId: null,
  revision: 0,
  savedAt: null,
  sync: { kind: "saved", at: null },
  recovery: null,
  unsynced: false,
};

export class DraftSync {
  private snapshot: DraftSnapshot = LOADING;
  private readonly listeners = new Set<Listener>();
  private readonly api: DraftApi;
  private readonly local: DraftLocalStore;
  private readonly onUnauthorized: () => void;
  private readonly now: () => number;
  private autosave: boolean;
  private readOnly: boolean;

  /** What the server holds: the draft's text, or the base version's when there is no draft. */
  private committed = "";
  /** The base version the server copy names (the draft's, or the version itself). */
  private committedBase: string | null = null;
  private baseSource = "";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private disposed = false;
  private localQueue: Promise<unknown> = Promise.resolve();

  constructor(options: DraftSyncOptions) {
    this.api = options.api;
    this.local = options.local;
    this.autosave = options.autosave;
    this.readOnly = options.readOnly ?? false;
    this.onUnauthorized = options.onUnauthorized ?? (() => {});
    this.now = options.now ?? Date.now;
  }

  getSnapshot = (): DraftSnapshot => this.snapshot;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * Open the editor (§13.5): the server draft; else `latest`; else empty. A local copy that differs
   * and was never saved is offered back as `recovery`.
   */
  async load(latest: BaseVersion | null): Promise<void> {
    this.set({ ...LOADING });
    while (this.inFlight) await this.inFlight; // never read the draft from before our own save
    let draft: ProgramDraft | null;
    let copy: LocalDraftCopy | null;
    try {
      [draft, copy] = await Promise.all([this.api.get(), this.local.read()]);
    } catch (error) {
      if (this.disposed) return;
      const apiError = toApiError(error);
      if (apiError.status === 401) this.onUnauthorized();
      this.set({ status: "error", error: apiError });
      return;
    }
    if (this.disposed) return;
    this.baseSource = latest?.source ?? "";
    const source = draft ? draft.source : this.baseSource;
    this.committed = source;
    this.committedBase = draft ? (draft.base_program_id ?? null) : (latest?.id ?? null);
    const recovery = copy && !copy.synced && copy.source !== source ? copy : null;
    this.set({
      status: "ready",
      error: null,
      source,
      baseProgramId: draft ? (draft.base_program_id ?? null) : (latest?.id ?? null),
      revision: draft?.revision ?? 0,
      savedAt: draft?.updated_at ?? null,
      sync: { kind: "saved", at: draft?.updated_at ?? null },
      recovery,
      unsynced: recovery !== null,
    });
  }

  setAutosave(on: boolean): void {
    this.autosave = on;
    if (this.snapshot.status !== "ready") return;
    if (on) this.schedule();
    else this.clearTimer();
    this.refreshSync();
  }

  setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    if (readOnly) this.clearTimer();
  }

  /** The engineer edited the text. */
  setSource(source: string): void {
    if (this.snapshot.status !== "ready" || this.readOnly) return;
    if (source === this.snapshot.source) return;
    // A refused draft (too large, say) is tried again once the engineer changes it.
    const sync =
      this.snapshot.sync.kind === "refused" ? { kind: "local" as const } : this.snapshot.sync;
    this.set({ source, sync });
    this.writeLocal();
    this.schedule();
    this.refreshSync();
  }

  /**
   * Put a version's text in the editor as the new base (opening a version, discarding back to it).
   * The draft is saved like any other edit.
   */
  loadVersion(version: BaseVersion): void {
    if (this.snapshot.status !== "ready" || this.readOnly) return;
    this.baseSource = version.source;
    if (this.snapshot.revision === 0) {
      this.committed = version.source;
      this.committedBase = version.id;
    }
    this.set({ source: version.source, baseProgramId: version.id });
    this.writeLocal();
    this.schedule();
    this.refreshSync();
  }

  /**
   * A version was saved from the editor (Save version or Run). It becomes the draft's base, and an
   * existing server draft is brought up to date so it never lags behind a version.
   */
  async versionSaved(version: BaseVersion): Promise<void> {
    if (this.snapshot.status !== "ready") return;
    this.baseSource = version.source;
    this.set({ baseProgramId: version.id });
    if (this.snapshot.revision === 0 && this.snapshot.source === version.source) {
      this.committed = version.source;
      this.committedBase = version.id;
    }
    if (this.snapshot.revision > 0 && !this.readOnly) await this.flush();
    this.writeLocal();
    this.refreshSync();
  }

  /** The text of the draft's base version, once loaded (Discard returns to it). */
  knowBaseSource(programId: string, source: string): void {
    if (this.snapshot.baseProgramId !== programId) return;
    this.baseSource = source;
    if (this.snapshot.revision === 0 && this.committedBase === programId) this.committed = source;
  }

  /** Send the draft now, whatever the setting (before a run, on Save version). */
  async flush(): Promise<void> {
    this.clearTimer();
    while (this.inFlight) await this.inFlight;
    if (this.needsSending()) await this.send();
  }

  /** Back to the base version: the server draft is deleted (alertdialog in §13.4). */
  async discard(): Promise<void> {
    if (this.snapshot.status !== "ready" || this.readOnly) return;
    this.clearTimer();
    while (this.inFlight) await this.inFlight;
    const revision = this.snapshot.revision;
    if (revision > 0) {
      try {
        await this.api.remove(revision);
      } catch (error) {
        this.handleFailure(error);
        return;
      }
    }
    this.committed = this.baseSource;
    this.committedBase = this.snapshot.baseProgramId;
    this.set({ source: this.baseSource, revision: 0, savedAt: null, recovery: null });
    this.writeLocal();
    this.refreshSync();
  }

  /** Resolve a conflict (§13.5): keep this editor's text, or take the other copy. */
  async resolveConflict(choice: "mine" | "theirs"): Promise<void> {
    const sync = this.snapshot.sync;
    if (sync.kind !== "conflict") return;
    const theirs = sync.theirs;
    if (choice === "theirs") {
      const source = theirs ? theirs.source : this.baseSource;
      const baseProgramId = theirs ? (theirs.base_program_id ?? null) : this.snapshot.baseProgramId;
      this.committed = source;
      this.committedBase = baseProgramId;
      this.set({
        source,
        baseProgramId,
        revision: theirs?.revision ?? 0,
        savedAt: theirs?.updated_at ?? null,
        sync: { kind: "saved", at: theirs?.updated_at ?? null },
      });
      this.writeLocal();
      this.refreshSync();
      return;
    }
    // Keep mine: write over the other copy, knowingly, with its revision.
    this.set({ revision: theirs?.revision ?? 0, sync: { kind: "saving" } });
    this.committed = theirs?.source ?? this.baseSource;
    this.committedBase = theirs ? (theirs.base_program_id ?? null) : null;
    await this.send();
  }

  /** Put the recovered copy in the editor (it is then saved like any edit). */
  restoreRecovery(): void {
    const recovery = this.snapshot.recovery;
    if (!recovery) return;
    this.set({ recovery: null });
    this.setSource(recovery.source);
  }

  /** Drop the recovered copy; the local copy is replaced by what the editor shows. */
  discardRecovery(): void {
    if (!this.snapshot.recovery) return;
    this.set({ recovery: null });
    this.writeLocal();
    this.refreshSync();
  }

  /** Retry after `offline` (the browser came back online). */
  retry(): void {
    if (this.snapshot.sync.kind === "offline") this.schedule(0);
  }

  /** Stop sending (the editor closed); late answers are ignored. */
  /** Anything here that the server does not hold: opening the page again must not replace it. */
  hasEdits(): boolean {
    return (
      this.snapshot.status === "ready" &&
      (this.inFlight !== null || this.snapshot.sync.kind === "conflict" || this.differs())
    );
  }

  /** The page showing this draft was left: with Autosave on, send what is waiting at once. */
  leave(): void {
    if (this.autosave && !this.readOnly) void this.flush();
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  /** Undo `dispose` (React's development double mount reuses the same instance). */
  resume(): void {
    this.disposed = false;
  }

  // --- internals ------------------------------------------------------------------------------

  private needsSending(): boolean {
    const s = this.snapshot;
    if (s.status !== "ready" || this.readOnly) return false;
    if (s.sync.kind === "conflict" || s.sync.kind === "refused") return false;
    return this.differs();
  }

  private differs(): boolean {
    const s = this.snapshot;
    return s.source !== this.committed || s.baseProgramId !== this.committedBase;
  }

  private schedule(delay = AUTOSAVE_DELAY_MS): void {
    if (!this.autosave || this.readOnly) return;
    this.clearTimer();
    if (!this.needsSending()) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.inFlight) {
        // A newer edit waits for the request on its way, then goes at once.
        void this.inFlight.then(() => this.schedule(0));
        return;
      }
      void this.send();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private send(): Promise<void> {
    const sent = this.snapshot.source;
    const body = {
      source: sent,
      base_program_id: this.snapshot.baseProgramId,
      revision: this.snapshot.revision,
    };
    const request = (async () => {
      try {
        const draft = await this.api.put(body);
        if (this.disposed) return;
        this.committed = draft.source;
        this.committedBase = draft.base_program_id ?? null;
        this.set({
          revision: draft.revision,
          savedAt: draft.updated_at,
          sync: { kind: "saved", at: draft.updated_at },
        });
        this.writeLocal();
      } catch (error) {
        if (this.disposed) return;
        this.handleFailure(error);
      }
    })();
    this.inFlight = request;
    void request.finally(() => {
      if (this.inFlight === request) this.inFlight = null;
      if (this.disposed) return;
      this.refreshSync();
      // Edits made while the request was on its way.
      if (this.snapshot.sync.kind !== "offline") this.schedule(0);
    });
    this.refreshSync();
    return request;
  }

  private handleFailure(error: unknown): void {
    const apiError = toApiError(error);
    if (apiError.status === 401) {
      this.onUnauthorized();
      this.set({ sync: { kind: "offline" } });
      return;
    }
    if (apiError.code === "conflict" && hasCurrent(apiError)) {
      this.clearTimer();
      this.set({ sync: { kind: "conflict", theirs: currentOf(apiError) } });
      return;
    }
    if (apiError.code === "network_error" || apiError.status === 429 || apiError.retryable) {
      this.set({ sync: { kind: "offline" } });
      const wait = (apiError.retryAfterSeconds ?? RETRY_DELAY_MS / 1000) * 1000;
      this.clearTimer();
      if (this.autosave) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.set({ sync: { kind: "saving" } });
          if (this.needsSending()) void this.send();
          else this.refreshSync();
        }, wait);
      }
      return;
    }
    this.clearTimer();
    this.set({ sync: { kind: "refused", message: apiError.message } });
  }

  /** Work out the sync badge from the state (conflict and refused stay until resolved). */
  private refreshSync(): void {
    const s = this.snapshot;
    if (s.status !== "ready") return;
    const sticky = s.sync.kind === "conflict" || s.sync.kind === "refused";
    const differs = this.differs();
    let sync: DraftSyncState = s.sync;
    if (!sticky) {
      if (this.inFlight) sync = { kind: "saving" };
      else if (!differs) sync = { kind: "saved", at: s.savedAt };
      else if (s.sync.kind === "offline") sync = s.sync;
      else if (this.autosave && !this.readOnly) sync = { kind: "saving" };
      else sync = { kind: "local" };
    }
    this.set({ sync, unsynced: differs || s.recovery !== null });
  }

  private writeLocal(): void {
    const s = this.snapshot;
    const copy = {
      source: s.source,
      baseProgramId: s.baseProgramId,
      serverRevision: s.revision,
      synced: !this.differs(),
      savedAt: this.now(),
    };
    // In order, so an older write never lands after a newer one.
    this.localQueue = this.localQueue.then(() => this.local.write(copy)).catch(() => {});
  }

  private set(patch: Partial<DraftSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** For tests: resolves once queued local writes have landed. */
  settled(): Promise<unknown> {
    return this.localQueue;
  }
}

function toApiError(error: unknown): ApiError {
  return isApiError(error) ? error : ApiError.fromNetworkError(error);
}

function hasCurrent(error: ApiError): boolean {
  const first = error.details?.[0];
  return first !== undefined && "current" in first;
}

function currentOf(error: ApiError): ProgramDraft | null {
  return (error.details?.[0]?.current as ProgramDraft | null | undefined) ?? null;
}
