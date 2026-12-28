import "fake-indexeddb/auto";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { meKey } from "@/lib/api/auth";
import {
  listLocalCopies,
  resetLocalDraftsForTests,
  writeLocalCopy,
} from "@/lib/drafts/local-drafts";

import {
  INVITATION_TOKEN_KEY,
  KEPT_LOCAL_STORAGE_KEYS,
  SESSION_CHANNEL,
  broadcastSession,
  clearClientState,
  subscribeSession,
} from "./client-state";
import { handleUnauthorized, navigation, resetUnauthorizedHandling, useSignOut } from "./session";

// What sign-out and an expired session clear (docs/specs/auth.md §12.1, §12.2).

function seedStorage() {
  localStorage.setItem("zoralogic-tour", "done");
  localStorage.setItem("zoralogic-theme", "dark");
  localStorage.setItem("zoralogic-compile-when-paused", "true");
  localStorage.setItem("zoralogic-autosave", "false");
  localStorage.setItem(
    "zoralogic-workspace-layout",
    JSON.stringify({ version: 1, left: { size: 264, collapsed: true } }),
  );
  localStorage.setItem(
    "zoralogic-playground",
    JSON.stringify({ open: { kind: "scratch" }, scratch: { id: "s", source: "PROGRAM p" } }),
  );
  sessionStorage.setItem(INVITATION_TOKEN_KEY, "invitation-token");
}

/** A workspace change that never reached the server (Autosave off). */
function seedLocalDraft() {
  return writeLocalCopy({
    userId: "user-ada",
    projectId: "project-1",
    source: "PROGRAM Main\nEND_PROGRAM\n",
    baseProgramId: null,
    serverRevision: 0,
    synced: false,
    savedAt: Date.now(),
  });
}

function cachedClient() {
  const client = new QueryClient();
  client.setQueryData(["projects", "list"], { items: [{ name: "Aeration basin" }] });
  client.setQueryData(meKey, { user: { email: "ada@example.com" } });
  return client;
}

let fetchMock: ReturnType<typeof vi.fn>;
let assign: ReturnType<typeof vi.fn<(url: string) => void>>;

beforeEach(async () => {
  resetLocalDraftsForTests();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase("zoralogic-drafts");
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
  localStorage.clear();
  sessionStorage.clear();
  resetUnauthorizedHandling();
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  assign = vi.fn<(url: string) => void>();
  vi.spyOn(navigation, "assign").mockImplementation(assign);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.pushState({}, "", "/");
});

describe("clearClientState", () => {
  it("removes cached responses, drafts and a pending invitation, and keeps preferences", () => {
    seedStorage();
    const client = cachedClient();
    clearClientState(client);
    expect(client.getQueryData(["projects", "list"])).toBeUndefined();
    expect(Object.keys(localStorage).sort()).toEqual([...KEPT_LOCAL_STORAGE_KEYS].sort());
    expect(sessionStorage.getItem(INVITATION_TOKEN_KEY)).toBeNull();
  });
});

describe("handleUnauthorized", () => {
  it("on a protected page: clears, clears the stale cookie, and goes to sign-in", async () => {
    window.history.pushState({}, "", "/projects?q=pump");
    seedStorage();
    const client = cachedClient();
    handleUnauthorized(client);
    handleUnauthorized(client); // a second 401 while leaving changes nothing
    await vi.waitFor(() =>
      expect(assign).toHaveBeenCalledWith("/sign-in?next=%2Fprojects%3Fq%3Dpump&reason=expired"),
    );
    expect(assign).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(new URL((fetchMock.mock.calls[0]![0] as Request).url).pathname).toBe(
      "/api/v1/auth/sign-out",
    );
    expect(Object.keys(localStorage).sort()).toEqual([...KEPT_LOCAL_STORAGE_KEYS].sort());
  });

  it("keeps the workspace's local draft copies for the same user (auth.md §12.2)", async () => {
    window.history.pushState({}, "", "/projects/project-1");
    await seedLocalDraft();
    handleUnauthorized(cachedClient());
    await vi.waitFor(() => expect(assign).toHaveBeenCalled());
    expect(await listLocalCopies()).toEqual([
      expect.objectContaining({ userId: "user-ada", projectId: "project-1" }),
    ]);
  });

  it("still goes to sign-in when the sign-out call fails", async () => {
    window.history.pushState({}, "", "/settings");
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    handleUnauthorized(new QueryClient());
    await vi.waitFor(() =>
      expect(assign).toHaveBeenCalledWith("/sign-in?next=%2Fsettings&reason=expired"),
    );
  });

  it("on a public page: clears and shows the page signed out, without leaving", () => {
    window.history.pushState({}, "", "/plants");
    const client = cachedClient();
    handleUnauthorized(client);
    expect(client.getQueryData(meKey)).toBeNull();
    expect(client.getQueryData(["projects", "list"])).toBeUndefined();
    expect(assign).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("useSignOut", () => {
  function wrapper(client: QueryClient) {
    return function Wrapper({ children }: { children: ReactNode }) {
      return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    };
  }

  it("clears local state, tells the other tabs and goes to sign-in, even offline", async () => {
    seedStorage();
    await seedLocalDraft();
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const posted: unknown[] = [];
    const listener = new BroadcastChannel(SESSION_CHANNEL);
    listener.onmessage = (event: MessageEvent) => posted.push(event.data);

    const client = cachedClient();
    const { result } = renderHook(() => useSignOut(), { wrapper: wrapper(client) });
    await act(() => result.current());

    expect(Object.keys(localStorage).sort()).toEqual([...KEPT_LOCAL_STORAGE_KEYS].sort());
    expect(client.getQueryData(["projects", "list"])).toBeUndefined();
    expect(await listLocalCopies()).toEqual([]);
    expect(assign).toHaveBeenCalledWith("/sign-in");
    await vi.waitFor(() =>
      expect(posted).toEqual([{ from: expect.any(String), message: { type: "signed-out" } }]),
    );
    listener.close();
  });
});

describe("session messages between tabs", () => {
  it("are not delivered back to the tab that sent them", async () => {
    const own = vi.fn();
    const unsubscribe = subscribeSession(own);
    const other = new BroadcastChannel(SESSION_CHANNEL);
    const fromOther: unknown[] = [];
    other.onmessage = (event: MessageEvent) => fromOther.push(event.data);

    broadcastSession({ type: "signed-out" });
    await vi.waitFor(() => expect(fromOther).toHaveLength(1));
    other.postMessage({ from: "another-tab", message: { type: "signed-in" } });
    await vi.waitFor(() => expect(own).toHaveBeenCalledWith({ type: "signed-in" }));
    expect(own).toHaveBeenCalledTimes(1);
    unsubscribe();
    other.close();
  });
});
