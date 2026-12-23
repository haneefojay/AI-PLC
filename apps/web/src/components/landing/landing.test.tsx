import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Landing } from "./landing";
import { RunWalkthrough } from "./run-walkthrough";

const replace = vi.fn();
let signedIn = false;

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/components/session/session", () => ({
  useMe: () => ({ data: signedIn ? { id: "u1" } : null, isPending: false }),
}));
vi.mock("@/components/theme/theme-toggle", () => ({ ThemeToggle: () => null }));

describe("Landing", () => {
  beforeEach(() => {
    signedIn = false;
    replace.mockClear();
  });

  it("leads with the headline and sends visitors to sign-up and the plants", () => {
    render(<Landing />);
    expect(
      screen.getByRole("heading", { level: 1, name: /PLC code, verified before it runs/ }),
    ).toBeInTheDocument();
    for (const link of screen.getAllByRole("link", { name: /Get started/ })) {
      expect(link).toHaveAttribute("href", "/sign-up");
    }
    for (const link of screen.getAllByRole("link", { name: "Browse the plants" })) {
      expect(link).toHaveAttribute("href", "/plants");
    }
    for (const link of screen.getAllByRole("link", { name: "Sign in" })) {
      expect(link).toHaveAttribute("href", "/sign-in");
    }
  });

  it("keeps the safety position in the FAQ", () => {
    render(<Landing />);
    expect(screen.getByText("Does the code go straight onto my PLC?")).toBeInTheDocument();
    expect(screen.getByText(/it is not certified for safety-critical use/)).toBeInTheDocument();
  });

  it("marks what is not available yet, and only that", () => {
    render(<Landing />);
    const item = (title: string) => {
      // The drawings repeat some of these words.
      const [element] = screen
        .getAllByText(title)
        .filter((match) => !match.closest("figure"))
        .map((match) => match.closest("li"));
      if (!element) throw new Error(`${title} is not in a list`);
      return within(element);
    };
    for (const title of [
      "Approve and deploy",
      "A person approves every deploy",
      // Until the import log of docs/evaluation/codesys-import.md says it passed.
      "CODESYS import",
    ]) {
      expect(item(title).getByText("Coming soon")).toBeInTheDocument();
    }
    for (const title of [
      "Describe",
      "Confirm the spec",
      "Generate",
      "Verify",
      "A spec you confirm",
      "Ladder and Structured Text",
      "Faults tried for you",
      "IEC 61131-3 Structured Text",
      "PLCopen XML",
      "Structured Text to take with you",
      "OpenPLC runtime",
    ]) {
      expect(item(title).queryByText("Coming soon")).not.toBeInTheDocument();
    }
    // Three labels, and one answer that says it in its sentence.
    expect(screen.getAllByText(/coming soon/i)).toHaveLength(4);
    // Only Structured Text is exported (export.v1 §7).
    expect(screen.queryByText(/export[^.]*ladder/i)).not.toBeInTheDocument();
  });

  it("sends a signed-in user on to their projects", () => {
    signedIn = true;
    render(<Landing />);
    expect(replace).toHaveBeenCalledWith("/projects");
  });
});

describe("RunWalkthrough", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("steps through the run on its own and loops", () => {
    render(<RunWalkthrough />);
    expect(screen.getByText(/1 of 6 · Describe the process/)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(screen.getByText(/2 of 6 · Confirm the spec/)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(4500 * 5);
    });
    expect(screen.getByText(/1 of 6 · Describe the process/)).toBeInTheDocument();
  });

  it("can be paused and moved to a step", async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    render(<RunWalkthrough />);
    await user.click(screen.getByRole("button", { name: "Pause the walkthrough" }));
    await user.click(screen.getByRole("button", { name: "Step 4: A fault fails a check" }));
    expect(screen.getByText(/4 of 6 · A fault fails a check/)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /step 4 of 6/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play the walkthrough" })).toBeInTheDocument();
  });

  it("starts paused on the last step when motion is reduced", () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...original(query),
      matches: query === "(prefers-reduced-motion: reduce)",
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as typeof window.matchMedia;
    try {
      render(<RunWalkthrough />);
      expect(screen.getByText(/6 of 6 · All checks pass/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Play the walkthrough" })).toBeInTheDocument();
    } finally {
      window.matchMedia = original;
    }
  });
});
