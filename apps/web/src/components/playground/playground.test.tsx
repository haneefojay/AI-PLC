import type { CompileResult, ToolchainInfo } from "@aiplc/ts-contracts";
import { QueryClient, QueryClientProvider, queryOptions } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { StEditorProps } from "@/components/editor/st-editor";
import { TooltipProvider } from "@/components/ui/tooltip";

import mixed from "../../../e2e/fixtures/compile/mixed.json";
import toolchainInfo from "../../../e2e/fixtures/toolchain-info.json";
import { findExample } from "../editor/examples";
import { Playground, scratchHasWork } from "./playground";
import { PLAYGROUND_STORAGE_KEY } from "./playground-store";

const compileSource = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/toolchain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/toolchain")>();
  const info = (await import("../../../e2e/fixtures/toolchain-info.json")).default;
  return {
    ...actual,
    compileSource,
    toolchainInfoQuery: queryOptions({
      queryKey: ["toolchain", "info"] as const,
      queryFn: async () => info as ToolchainInfo,
    }),
  };
});

// Monaco is exercised in the grammar tests and the browser; here the editor is a plain textarea.
vi.mock("@/components/editor/st-editor", () => ({
  EditorSkeleton: () => <div>Loading the editor</div>,
  StEditor: ({ value, onChange, mode, ariaLabel, banner, diagnostics }: StEditorProps) => (
    <div>
      {banner}
      <textarea
        aria-label={ariaLabel}
        value={value}
        readOnly={mode !== "edit"}
        data-mode={mode}
        data-diagnostics={diagnostics?.length ?? 0}
        onChange={(event) => onChange?.(event.target.value)}
      />
    </div>
  ),
}));

// The shell's header polls the API; the playground's own content is what is tested here.
vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({
    children,
    breadcrumb,
    statusBar,
  }: {
    children: ReactNode;
    breadcrumb?: ReactNode;
    statusBar?: ReactNode;
  }) => (
    <div>
      <nav aria-label="Breadcrumb">{breadcrumb}</nav>
      <main>{children}</main>
      {statusBar}
    </div>
  ),
}));

const MIXED = mixed.response as CompileResult;
const TANK = findExample("tank_fill")!;

function renderPlayground() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <Playground />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

function saved() {
  return JSON.parse(localStorage.getItem(PLAYGROUND_STORAGE_KEY) ?? "null");
}

function statusBar() {
  return screen.getByRole("contentinfo", { name: "Status" });
}

beforeEach(() => {
  localStorage.clear();
  compileSource.mockReset();
});

describe("Playground", () => {
  it("starts empty with the ways to begin and the examples", () => {
    renderPlayground();
    expect(screen.getByRole("heading", { level: 1, name: "Playground" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start from blank" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Paste a program" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open a .st file" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Tank fill with interlocks/ })).not.toHaveLength(
      0,
    );
    expect(within(statusBar()).getByText("Not compiled")).toBeInTheDocument();
  });

  it("opens an example read-only and never compiles it", async () => {
    const user = userEvent.setup();
    renderPlayground();
    await user.click(screen.getAllByRole("button", { name: /Tank fill with interlocks/ })[0]!);

    const editor = screen.getByRole("textbox", {
      name: "Structured Text: tank_fill.st (read-only)",
    });
    expect(editor).toHaveValue(TANK.source);
    expect(editor).toHaveAttribute("data-mode", "readonly");
    expect(screen.getByText(/Examples are read-only and are not compiled/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit a copy" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Compile/ })).not.toBeInTheDocument();
    expect(within(statusBar()).getByText("Example · read-only")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(
      "Playground/tank_fill.st",
    );

    fireEvent.keyDown(window, { key: "F7" });
    expect(compileSource).not.toHaveBeenCalled();
  });

  it("edits a copy, keeps it in this browser and compiles it on demand", async () => {
    const user = userEvent.setup();
    compileSource.mockResolvedValue(MIXED);
    renderPlayground();
    await user.click(screen.getAllByRole("button", { name: /Tank fill with interlocks/ })[0]!);
    await user.click(screen.getByRole("button", { name: "Edit a copy" }));

    const editor = screen.getByRole("textbox", { name: "Structured Text: tank_fill.st" });
    expect(editor).toHaveAttribute("data-mode", "edit");
    expect(saved()).toMatchObject({
      open: { kind: "scratch" },
      scratch: { fileName: "tank_fill.st", source: TANK.source, baseExampleId: "tank_fill" },
    });
    expect(screen.getByRole("button", { name: "Changes vs example" })).toBeInTheDocument();

    fireEvent.change(editor, { target: { value: mixed.source } });
    expect(saved().scratch.source).toBe(mixed.source);

    await user.click(screen.getByRole("button", { name: /^Compile/ }));
    expect(compileSource).toHaveBeenCalledWith(mixed.source, expect.any(AbortSignal));
    expect(await screen.findByText("1 error · 1 warning")).toBeInTheDocument();
    expect(within(statusBar()).getByText(/^Failed \d\d:\d\d:\d\d · 1\.\d s$/)).toBeInTheDocument();
    expect(editor).toHaveAttribute("data-diagnostics", "2");
    expect(screen.getByRole("tab", { name: "Problems, 2" })).toBeInTheDocument();
  });

  it("compiles with Ctrl B or F7 from outside the editor", async () => {
    compileSource.mockResolvedValue(MIXED);
    localStorage.setItem(
      PLAYGROUND_STORAGE_KEY,
      JSON.stringify({
        open: { kind: "scratch" },
        scratch: { id: "a", fileName: "mine.st", source: mixed.source, baseExampleId: null },
      }),
    );
    renderPlayground();
    await act(async () => {
      fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    });
    expect(compileSource).toHaveBeenCalledTimes(1);
  });

  it("asks before replacing a scratch file that has work in it", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      PLAYGROUND_STORAGE_KEY,
      JSON.stringify({
        open: { kind: "example", exampleId: "batch_counter" },
        scratch: {
          id: "a",
          fileName: "mine.st",
          source: "PROGRAM mine\nEND_PROGRAM\n",
          baseExampleId: null,
        },
      }),
    );
    renderPlayground();
    await user.click(screen.getByRole("button", { name: "Edit a copy" }));

    const dialog = screen.getByRole("alertdialog", { name: "Replace your scratch file?" });
    expect(within(dialog).getByRole("button", { name: "Keep my file" })).toHaveFocus();
    await user.click(within(dialog).getByRole("button", { name: "Keep my file" }));
    expect(saved().scratch.fileName).toBe("mine.st");

    await user.click(screen.getByRole("button", { name: "Edit a copy" }));
    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(saved().scratch).toMatchObject({
      fileName: "batch_counter.st",
      baseExampleId: "batch_counter",
    });
    expect(
      screen.getByRole("textbox", { name: "Structured Text: batch_counter.st" }),
    ).toBeInTheDocument();
  });

  it("opens a pasted program as the scratch file", async () => {
    const user = userEvent.setup();
    renderPlayground();
    await user.click(screen.getByRole("button", { name: "Paste a program" }));
    const dialog = screen.getByRole("dialog", { name: "Paste a program" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "Structured Text" }),
      "PROGRAM p END_PROGRAM",
    );
    await user.click(within(dialog).getByRole("button", { name: "Open as scratch file" }));
    expect(screen.getByRole("textbox", { name: "Structured Text: pasted.st" })).toHaveValue(
      "PROGRAM p END_PROGRAM",
    );
  });

  it("opens the shortcuts sheet with ? when not typing", async () => {
    renderPlayground();
    fireEvent.keyDown(document.body, { key: "?" });
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("shows the compiler details from the toolchain endpoint", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      PLAYGROUND_STORAGE_KEY,
      JSON.stringify({ open: { kind: "example", exampleId: "tank_fill" }, scratch: null }),
    );
    renderPlayground();
    const version = `${toolchainInfo.compiler.name} ${toolchainInfo.compiler.version}`;
    await user.click(
      await screen.findByRole("button", { name: `${version}: show compiler details` }),
    );
    expect(screen.getByRole("tab", { name: "Compiler", selected: true })).toBeInTheDocument();
    expect(screen.getByText(toolchainInfo.runtime.image)).toBeInTheDocument();
  });

  it("warns in the status bar as the program nears the 64 KiB limit", () => {
    localStorage.setItem(
      PLAYGROUND_STORAGE_KEY,
      JSON.stringify({
        open: { kind: "scratch" },
        scratch: {
          id: "a",
          fileName: "big.st",
          source: "x".repeat(60 * 1024),
          baseExampleId: null,
        },
      }),
    );
    renderPlayground();
    expect(within(statusBar()).getByText("UTF-8 · 60 KiB of 64 KiB")).toHaveAttribute(
      "data-tone",
      "warning",
    );
  });
});

describe("scratchHasWork", () => {
  it.each([
    [null, false],
    [{ id: "a", fileName: "a.st", source: "  \n", baseExampleId: null }, false],
    [{ id: "a", fileName: "a.st", source: TANK.source, baseExampleId: "tank_fill" }, false],
    [{ id: "a", fileName: "a.st", source: `${TANK.source}x`, baseExampleId: "tank_fill" }, true],
    [{ id: "a", fileName: "a.st", source: "PROGRAM p", baseExampleId: null }, true],
  ])("%o → %s", (scratch, expected) => {
    expect(scratchHasWork(scratch)).toBe(expected);
  });
});

describe("isTypingTarget", () => {
  it("treats text fields and the code editor as typing, buttons not", async () => {
    const { isTypingTarget } = await import("@/lib/use-platform");
    const input = document.createElement("input");
    const monaco = document.createElement("div");
    monaco.className = "monaco-editor";
    const inner = document.createElement("div");
    monaco.append(inner);
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(document.createElement("textarea"))).toBe(true);
    expect(isTypingTarget(inner)).toBe(true);
    expect(isTypingTarget(document.createElement("button"))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("shortcut labels", () => {
  it("names the modifier for the platform", async () => {
    const { shortcutText, PLAYGROUND_SHORTCUTS } = await import("./shortcuts-dialog");
    expect(shortcutText(PLAYGROUND_SHORTCUTS[0]!.keys, false)).toBe("Ctrl B or F7");
    expect(shortcutText(PLAYGROUND_SHORTCUTS[0]!.keys, true)).toBe("⌘ B or F7");
  });
});
