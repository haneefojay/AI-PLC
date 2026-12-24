import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { meKey } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";

import { isStepUpCancelled, StepUpProvider, useStepUp } from "./step-up";

// Step-up (auth.md §7.4, design spec §12.10): a 403 reauthentication_required opens the dialog;
// after the user confirms, the action runs once more.

const reauthRequired = () =>
  new ApiError({
    code: "reauthentication_required",
    message: "Confirm it's you to continue.",
    status: 403,
    retryable: false,
    requestId: "r",
  });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

function setup(action: () => Promise<string>, mfa = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(meKey, { user: { mfa_enabled: mfa } });
  const outcome: { value?: string; error?: unknown } = {};
  function Runner() {
    const run = useStepUp();
    useEffect(() => {
      run(action).then(
        (value) => (outcome.value = value),
        (error: unknown) => (outcome.error = error),
      );
    }, [run]);
    return null;
  }
  render(
    <QueryClientProvider client={client}>
      <StepUpProvider>
        <Runner />
      </StepUpProvider>
    </QueryClientProvider>,
  );
  return outcome;
}

describe("useStepUp", () => {
  it("asks for the password, confirms, and runs the action once more", async () => {
    const action = vi.fn().mockRejectedValueOnce(reauthRequired()).mockResolvedValue("done");
    const outcome = setup(action);
    const user = userEvent.setup();

    expect(await screen.findByRole("dialog", { name: "Confirm it's you" })).toBeInTheDocument();
    // The safe choice has the initial focus.
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "my password");
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(outcome.value).toBe("done"));
    expect(action).toHaveBeenCalledTimes(2);
    const request = fetchMock.mock.calls[0]![0] as Request;
    expect(new URL(request.url).pathname).toBe("/api/v1/auth/reauthenticate");
    expect(await request.json()).toEqual({ password: "my password" });
  });

  it("asks for a code, never a password, when the action needs the second factor", async () => {
    const error = new ApiError({
      code: "mfa_required",
      message: "Enter a code from your authenticator app to continue.",
      status: 403,
      retryable: false,
      requestId: "r",
    });
    const action = vi.fn().mockRejectedValueOnce(error).mockResolvedValue("done");
    const outcome = setup(action, true);
    const user = userEvent.setup();
    expect(await screen.findByLabelText("Authentication code")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /password/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Use a recovery code instead" }));
    await user.type(screen.getByLabelText("Recovery code"), "abcd-efgh-jkmn");
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(outcome.value).toBe("done"));
    expect(await (fetchMock.mock.calls[0]![0] as Request).json()).toEqual({
      code: "abcd-efgh-jkmn",
    });
  });

  it("asks for a code first when two-step verification is on", async () => {
    setup(vi.fn().mockRejectedValueOnce(reauthRequired()).mockResolvedValue("done"), true);
    expect(await screen.findByLabelText("Authentication code")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use your password instead" })).toBeInTheDocument();
  });

  it("cancelling rejects with StepUpCancelled and does not retry", async () => {
    const action = vi.fn().mockRejectedValue(reauthRequired());
    const outcome = setup(action);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(isStepUpCancelled(outcome.error)).toBe(true));
    expect(action).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes other errors through without a dialog", async () => {
    const failure = new Error("boom");
    const outcome = setup(vi.fn().mockRejectedValue(failure));
    await act(async () => {});
    await waitFor(() => expect(outcome.error).toBe(failure));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
