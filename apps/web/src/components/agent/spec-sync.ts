import type { IoSpec, SpecState, SpecVersion } from "@aiplc/ts-contracts";

import { ApiError, isApiError } from "@/lib/api/errors";
import { InterruptedReplyError } from "@/lib/api/spec";

import { refusalProblems, sameJson, specProblems, type SpecProblem } from "./spec-model";

/**
 * Keeps the spec on screen in step with the server's draft (docs/specs/io-spec.md, design spec
 * §14.2, §14.3).
 *
 * - An edit is sent about 0.8 s after typing stops, one request at a time. A draft the API would
 *   refuse is not sent.
 * - A message carries the draft's revision, so edits are sent first and wait while the reply is
 *   prepared.
 * - A stale revision never overwrites anything: editing pauses until the engineer chooses.
 *
 * No React here: `useSpec` subscribes to it.
 */

export const SPEC_SAVE_DELAY_MS = 800;
const RETRY_DELAY_MS = 5000;

export type SpecSyncState =
  | { kind: "saved" }
  | { kind: "saving" }
  /** Not sent: the draft has a problem the API would refuse. */
  | { kind: "blocked" }
  /** The API could not be reached; the edit is sent again. */
  | { kind: "offline" }
  /** The server's draft moved on; `theirs` is its state. */
  | { kind: "conflict"; theirs: SpecState }
  | { kind: "refused"; message: string };

/** Why the last message got no reply (design spec §14.2). */
export type TurnFailure =
  | { kind: "interrupted" }
  /** A safe code: `budget_exhausted`, `ai_paused`, `provider_error`, `invalid_reply`, `conflict`. */
  | { kind: "code"; code: string }
  | { kind: "refused"; error: ApiError };

export interface SpecSnapshot {
  status: "loading" | "ready" | "error";
  error: ApiError | null;
  /** The last state read from the server. */
  server: SpecState | null;
  /** The draft on screen, with edits that may not be sent yet. */
  draft: IoSpec | null;
  /** The chosen plant; undefined while nothing was chosen and there is no draft to keep it. */
  plantId: string | null | undefined;
  problems: SpecProblem[];
  sync: SpecSyncState;
  /** The message a reply is being prepared for. */
  pending: { message: string; reply: string } | null;
  failure: { message: string; why: TurnFailure } | null;
  /** The last complete reply, announced once. */
  lastReply: string;
  confirming: boolean;
}

export interface SpecApi {
  get(): Promise<SpecState>;
  patch(body: { revision: number; draft: IoSpec; plant_id?: string | null }): Promise<SpecState>;
  confirm(revision: number): Promise<SpecVersion>;
  send(
    body: { revision: number; message: string; plant_id?: string | null },
    onText: (text: string) => void,
  ): Promise<{ revision: number } | { code: string }>;
}

const EMPTY: SpecSnapshot = {
  status: "loading",
  error: null,
  server: null,
  draft: null,
  plantId: undefined,
  problems: [],
  sync: { kind: "saved" },
  pending: null,
  failure: null,
  lastReply: "",
  confirming: false,
};

function toApiError(error: unknown): ApiError {
  return isApiError(error) ? error : ApiError.fromNetworkError(error);
}

export class SpecSync {
  private snapshot: SpecSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private loading: Promise<void> | null = null;
  private disposed = false;

  constructor(
    private api: SpecApi,
    private onUnauthorized: () => void = () => {},
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SpecSnapshot => this.snapshot;

  /** Edits on screen that the server does not have. */
  hasEdits(): boolean {
    const { server, draft, plantId } = this.snapshot;
    if (!server || !draft) return false;
    return !sameJson(draft, server.draft) || (plantId !== undefined && plantId !== server.plant_id);
  }

  private set(change: Partial<SpecSnapshot>): void {
    if (this.disposed) return;
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of this.listeners) listener();
  }

  private adopt(state: SpecState): void {
    const { plantId } = this.snapshot;
    const chosen =
      plantId !== undefined ? plantId : state.messages.length ? state.plant_id : plantId;
    this.set({
      status: "ready",
      error: null,
      server: state,
      draft: state.draft,
      // Before a draft exists the choice is only in this browser.
      plantId: state.draft ? state.plant_id : chosen,
      problems: state.draft ? specProblems(state.draft) : [],
      sync: { kind: "saved" },
    });
  }

  /** Read the server's state, unless edits or a reply would be lost by it. */
  load(): Promise<void> {
    if (this.busy() || this.hasEdits()) return Promise.resolve();
    this.loading ??= (async () => {
      try {
        const state = await this.api.get();
        if (!this.busy() && !this.hasEdits()) this.adopt(state);
      } catch (error) {
        const apiError = toApiError(error);
        if (apiError.status === 401) this.onUnauthorized();
        // What is on screen stays: a failed refresh is not a failed page.
        if (!this.snapshot.server) this.set({ status: "error", error: apiError });
      } finally {
        this.loading = null;
      }
    })();
    return this.loading;
  }

  private busy(): boolean {
    return (
      !!this.inFlight ||
      !!this.snapshot.pending ||
      this.snapshot.confirming ||
      this.snapshot.sync.kind === "conflict"
    );
  }

  /** Whether the draft can be edited now (not while the agent prepares a new one). */
  get editable(): boolean {
    const { status, pending, confirming, sync } = this.snapshot;
    return status === "ready" && !pending && !confirming && sync.kind !== "conflict";
  }

  edit(change: (draft: IoSpec) => IoSpec): void {
    const { draft } = this.snapshot;
    if (!draft || !this.editable) return;
    const next = change(draft);
    this.set({ draft: next, problems: specProblems(next) });
    this.schedule(SPEC_SAVE_DELAY_MS);
  }

  /** Choose a plant (null: none). With a draft the server pins the plant's I/O into it. */
  choosePlant(plantId: string | null): void {
    if (this.snapshot.draft && !this.editable) return;
    this.set({ plantId });
    if (this.snapshot.draft) this.schedule(0);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(delay: number): void {
    this.clearTimer();
    if (this.disposed || this.snapshot.sync.kind === "conflict") return;
    if (!this.hasEdits()) {
      if (!this.inFlight) this.set({ sync: { kind: "saved" } });
      return;
    }
    if (this.snapshot.problems.some((p) => p.blocks === "save")) {
      this.set({ sync: { kind: "blocked" } });
      return;
    }
    if (this.snapshot.sync.kind !== "offline") this.set({ sync: { kind: "saving" } });
    this.timer = setTimeout(() => void this.save(), delay);
  }

  /** Send what is waiting. True once the server holds exactly what the screen shows. */
  async flush(): Promise<boolean> {
    this.clearTimer();
    if (this.inFlight) await this.inFlight;
    if (this.hasEdits() && !this.snapshot.problems.some((p) => p.blocks === "save")) {
      this.clearTimer();
      await this.save();
    }
    return !this.hasEdits() && this.snapshot.sync.kind === "saved";
  }

  private save(): Promise<void> {
    this.timer = null;
    if (this.inFlight) return this.inFlight;
    const { server, draft, plantId } = this.snapshot;
    if (!server || !draft || this.disposed) return Promise.resolve();
    const request = (async () => {
      try {
        const state = await this.api.patch({
          revision: server.revision,
          draft,
          ...(plantId === undefined ? {} : { plant_id: plantId }),
        });
        const current = this.snapshot;
        const untouched = current.draft === draft && current.plantId === plantId;
        if (untouched) this.adopt(state);
        // Typed on while the request was on its way: keep that, on the new revision.
        else this.set({ server: state });
      } catch (error) {
        await this.saveFailed(toApiError(error), draft);
      }
    })();
    this.inFlight = request;
    return request.finally(() => {
      this.inFlight = null;
      if (this.snapshot.sync.kind === "saving") this.schedule(0);
    });
  }

  private async saveFailed(error: ApiError, sent: IoSpec): Promise<void> {
    if (error.status === 401) {
      this.onUnauthorized();
      this.set({ sync: { kind: "offline" } });
    } else if (error.code === "conflict") {
      await this.openConflict(error);
    } else if (error.status === null || error.retryable) {
      this.set({ sync: { kind: "offline" } });
      this.clearTimer();
      this.timer = setTimeout(
        () => void this.save(),
        error.retryAfterSeconds ? error.retryAfterSeconds * 1000 : RETRY_DELAY_MS,
      );
    } else if (this.snapshot.draft === sent) {
      const refused = refusalProblems(sent, error.message, error.details);
      this.set({
        sync: { kind: "refused", message: error.message },
        problems: [...specProblems(sent), ...refused],
      });
    }
  }

  private async openConflict(error: ApiError): Promise<void> {
    try {
      const theirs = await this.api.get();
      const { server, draft, plantId } = this.snapshot;
      if (server && theirs.revision === server.revision) {
        // Refused for another reason than the revision (an archived project).
        this.set({ sync: { kind: "refused", message: error.message } });
      } else if (sameJson(theirs.draft, draft) && theirs.plant_id === (plantId ?? null)) {
        this.adopt(theirs);
      } else {
        this.clearTimer();
        this.set({ sync: { kind: "conflict", theirs } });
      }
    } catch {
      this.set({ sync: { kind: "offline" } });
      this.timer = setTimeout(() => void this.save(), RETRY_DELAY_MS);
    }
  }

  /** The engineer's choice in the conflict dialog. */
  resolveConflict(keep: "mine" | "theirs"): void {
    const { sync } = this.snapshot;
    if (sync.kind !== "conflict") return;
    if (keep === "theirs") {
      this.adopt(sync.theirs);
      return;
    }
    this.set({ server: sync.theirs, sync: { kind: "saving" } });
    this.schedule(0);
  }

  /** Send a message; resolves true when the reply is part of the conversation. */
  async send(message: string): Promise<boolean> {
    const text = message.trim();
    if (!text || this.snapshot.pending || this.snapshot.status !== "ready") return false;
    if (this.hasEdits() && !(await this.flush())) return false;
    const { server, plantId } = this.snapshot;
    if (!server || !this.editable) return false;
    this.set({ pending: { message: text, reply: "" }, failure: null });
    const fail = (why: TurnFailure) => this.set({ failure: { message: text, why } });
    let stored = false;
    try {
      const result = await this.api.send(
        {
          revision: server.revision,
          message: text,
          ...(plantId === undefined ? {} : { plant_id: plantId }),
        },
        (reply) => this.set({ pending: { message: text, reply } }),
      );
      if ("code" in result) {
        await this.reload();
        fail({ kind: "code", code: result.code });
      } else {
        // The reply is stored; if reading it back fails, the page says so and offers Retry.
        stored = true;
        await this.reload();
      }
    } catch (error) {
      if (error instanceof InterruptedReplyError) {
        const before = server.messages.length;
        const state = await this.reload();
        // Another tab may have written meanwhile: only this message counts as this turn.
        stored = !!state?.messages.slice(before).some((m) => m.role === "user" && m.text === text);
        if (!stored) fail({ kind: "interrupted" });
      } else {
        const apiError = toApiError(error);
        if (apiError.status === 401) this.onUnauthorized();
        if (apiError.code === "conflict") {
          await this.reload();
          fail({ kind: "code", code: "conflict" });
        } else fail({ kind: "refused", error: apiError });
      }
    }
    const last = this.snapshot.server?.messages.at(-1);
    this.set({
      pending: null,
      ...(stored && last?.role === "assistant" ? { lastReply: last.text } : {}),
    });
    return stored;
  }

  private async reload(): Promise<SpecState | null> {
    try {
      const state = await this.api.get();
      this.adopt(state);
      return state;
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.status === 401) this.onUnauthorized();
      this.set({ status: "error", error: apiError });
      return null;
    }
  }

  clearFailure(): void {
    this.set({ failure: null });
  }

  /** Confirm what is on screen; null when it was refused, with the reasons as problems. */
  async confirm(): Promise<SpecVersion | null> {
    if (!this.editable || !(await this.flush())) return null;
    const { server, draft } = this.snapshot;
    if (!server || !draft || !this.editable) return null;
    this.set({ confirming: true });
    try {
      const version = await this.api.confirm(server.revision);
      await this.reload();
      return version;
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.status === 401) this.onUnauthorized();
      else if (apiError.code === "conflict") await this.openConflict(apiError);
      else if (apiError.code === "validation_error") {
        const refused = refusalProblems(draft, apiError.message, apiError.details);
        this.set({ problems: [...specProblems(draft), ...refused] });
      } else throw apiError;
      return null;
    } finally {
      this.set({ confirming: false });
    }
  }

  dispose(): void {
    this.clearTimer();
    this.disposed = true;
    this.listeners.clear();
  }
}
