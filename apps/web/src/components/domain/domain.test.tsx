import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

import { ConnectionIndicator } from "./connection-indicator";
import { DRAFT_LABEL_TEXT, DraftLabel } from "./draft-label";
import { EmptyState } from "./empty-state";
import { ErrorState } from "./error-state";
import { ScriptedLabel } from "./scripted-label";
import { StatusBadge } from "./status-badge";
import { TagChip } from "./tag-chip";
import { VerificationBadge, type VerificationOutcome } from "./verification-badge";

describe("TagChip", () => {
  it("shows tag, address and value exactly as defined, in monospace", () => {
    render(<TagChip tag="T2_HIGH" address="%IX0.6" value="0" />);
    const chip = screen.getByText("T2_HIGH").closest("[data-slot=tag-chip]")!;
    expect(chip).toHaveClass("font-mono");
    expect(chip).toHaveTextContent("T2_HIGH%IX0.6value 0");
    expect(chip).not.toHaveAttribute("data-energised");
  });

  it("states energised in text, not only colour", () => {
    render(<TagChip tag="P1_FEED" address="%QX0.0" value="1" energised />);
    const chip = screen.getByText("P1_FEED").closest("[data-slot=tag-chip]")!;
    expect(chip).toHaveAttribute("data-energised", "true");
    expect(chip).toHaveTextContent("energised");
  });
});

describe("StatusBadge", () => {
  it.each(["neutral", "danger", "warning", "success", "action", "energised"] as const)(
    "%s pairs an icon with its label",
    (tone) => {
      render(<StatusBadge tone={tone} label="E-stop active" />);
      const badge = screen.getByText("E-stop active");
      expect(badge).toHaveAttribute("data-tone", tone);
      expect(badge.querySelector("svg[aria-hidden=true]")).not.toBeNull();
    },
  );
});

describe("VerificationBadge", () => {
  const outcomes: VerificationOutcome[] = [
    "passed",
    "failed",
    "error",
    "timed_out",
    "cancelled",
    "running",
    "queued",
    "not_verified",
  ];

  it("uses the success tone only for passed (no false pass)", () => {
    for (const outcome of outcomes) {
      const { container, unmount } = render(<VerificationBadge outcome={outcome} level={3} />);
      const tone = container.querySelector("[data-tone]")!.getAttribute("data-tone");
      expect(tone === "success", outcome).toBe(outcome === "passed");
      unmount();
    }
  });

  it("names the level for a finished verdict only", () => {
    const { rerender } = render(<VerificationBadge outcome="passed" level={3} />);
    expect(screen.getByText(/Level 3: Reference plant/)).toBeInTheDocument();
    rerender(<VerificationBadge outcome="running" level={3} />);
    expect(screen.queryByText(/Level 3/)).toBeNull();
    expect(screen.getByText("Verifying")).toBeInTheDocument();
  });
});

describe("DraftLabel", () => {
  it("is a note with the exact draft wording", () => {
    render(<DraftLabel />);
    expect(screen.getByRole("note")).toHaveTextContent(DRAFT_LABEL_TEXT);
    expect(DRAFT_LABEL_TEXT).toBe("Draft — requires engineer review");
  });
});

describe("ScriptedLabel", () => {
  it("names stored answers, and says when the model was not recorded", () => {
    const { rerender } = render(<ScriptedLabel scripted />);
    expect(screen.getByText("Scripted model").querySelector("svg[aria-hidden=true]")).toBeTruthy();
    rerender(<ScriptedLabel scripted={null} />);
    expect(screen.getByText("Model not recorded")).toBeVisible();
  });

  it.each([false, undefined])("says nothing for %s", (scripted) => {
    const { container } = render(<ScriptedLabel scripted={scripted} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("EmptyState", () => {
  it("renders title, description and action", () => {
    render(
      <EmptyState
        title="No I/O defined yet"
        description="Confirm the I/O list to see tags here."
        action={<button>Review I/O list</button>}
      />,
    );
    expect(screen.getByText("No I/O defined yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review I/O list" })).toBeInTheDocument();
  });
});

describe("ConnectionIndicator", () => {
  it.each([
    ["connected", "API connected"],
    ["connecting", "API connecting"],
    ["reconnecting", "API reconnecting"],
    ["offline", "API offline"],
  ] as const)("%s reads %s as a polite status", (status, text) => {
    render(<ConnectionIndicator status={status} subject="API" />);
    const indicator = screen.getByRole("status");
    expect(indicator).toHaveAttribute("aria-live", "polite");
    expect(indicator).toHaveTextContent(text);
  });
});

describe("ErrorState", () => {
  const unavailable = new ApiError({
    code: "service_unavailable",
    message: "The run queue is not reachable.",
    status: 503,
    retryable: true,
    requestId: "0b9c2e5f8a3d4e7f9a1b2c3d4e5f6a7b",
  });

  it("shows message, code and request id, and retries when retryable", async () => {
    const onRetry = vi.fn();
    render(<ErrorState title="Could not start the run" error={unavailable} onRetry={onRetry} />);
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("The run queue is not reachable.")).toBeInTheDocument();
    expect(alert).toHaveTextContent("service_unavailable (HTTP 503)");
    expect(alert).toHaveTextContent("0b9c2e5f8a3d4e7f9a1b2c3d4e5f6a7b");
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("offers no retry for a non-retryable error", () => {
    const notFound = new ApiError({
      code: "not_found",
      message: "Project not found.",
      status: 404,
      retryable: false,
      requestId: "abc12345",
    });
    render(<ErrorState title="Could not open the project" error={notFound} onRetry={() => {}} />);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("copies the request id", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    render(<ErrorState title="Could not start the run" error={unavailable} />);
    await user.click(screen.getByRole("button", { name: "Copy request ID" }));
    expect(writeText).toHaveBeenCalledWith("0b9c2e5f8a3d4e7f9a1b2c3d4e5f6a7b");
    expect(await screen.findByRole("button", { name: "Request ID copied" })).toBeInTheDocument();
  });

  it("wraps non-API errors in a safe message", () => {
    render(<ErrorState title="Could not render" error={new TypeError("x is undefined")} />);
    expect(screen.getByRole("alert")).toHaveTextContent("client_error");
    expect(screen.getByRole("alert")).not.toHaveTextContent("x is undefined");
  });
});
