import type { LadderModel } from "@aiplc/ts-contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { LadderEditPanel, type LadderEditPanelProps } from "./ladder-edit-panel";

const model = {
  version: 1,
  name: "m",
  io: [],
  variables: [],
  rungs: [
    {
      id: "delay",
      kind: "logic",
      comment: "Wait",
      logic: { type: "no", tag: "START" },
      block: { type: "ton", name: "T1", preset_ms: 2000 },
      outputs: [{ type: "coil", tag: "MOTOR" }],
    },
  ],
} as unknown as LadderModel;

function show(over: Partial<LadderEditPanelProps> = {}) {
  const onEdit = vi.fn<(model: LadderModel) => void>();
  const props: LadderEditPanelProps = {
    model,
    selection: { rung: "delay", path: "block" },
    disabledReason: null,
    onEdit,
    edits: 0,
    check: "ok",
    onRetryCheck: vi.fn(),
    faults: [],
    onDiscard: vi.fn(),
    onSave: vi.fn(),
    saving: false,
    ...over,
  };
  render(<LadderEditPanel {...props} />);
  return props;
}

const edited = (props: LadderEditPanelProps) => vi.mocked(props.onEdit).mock.calls.at(-1)?.[0];

describe("LadderEditPanel", () => {
  it("switches a contact", async () => {
    const props = show({ selection: { rung: "delay", path: "logic" } });
    expect(screen.getByRole("button", { name: /^NO,/ })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: /^NC,/ }));
    expect(edited(props)?.rungs[0]).toMatchObject({ logic: { type: "nc", tag: "START" } });
  });

  it("changes a timer's preset, and says why a value is refused", async () => {
    const props = show();
    const field = screen.getByRole("textbox", { name: "Preset T1" });
    expect(field).toHaveValue("2 s");
    await userEvent.clear(field);
    await userEvent.type(field, "3{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("Write a number with ms, s, min or h");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(props.onEdit).not.toHaveBeenCalled();
    await userEvent.type(field, " s{Enter}");
    expect(edited(props)?.rungs[0]).toMatchObject({ block: { preset_ms: 3000 } });
  });

  it("changes a named time, and says which other rungs it changes", async () => {
    const [rung] = model.rungs;
    const timed = (id: string) => ({
      ...rung,
      id,
      block: { type: "ton", name: `T_${id}`, preset_ms: "WAIT_TIME" },
    });
    const props = show({
      model: {
        ...model,
        times: [{ name: "WAIT_TIME", value_ms: 9000 }],
        rungs: [timed("delay"), timed("other")],
      } as unknown as LadderModel,
    });
    const field = screen.getByRole("textbox", { name: "Time WAIT_TIME" });
    expect(field).toHaveValue("9 s");
    expect(screen.getByText(/Also changes/)).toHaveTextContent("Also changes other.");
    await userEvent.clear(field);
    await userEvent.type(field, "3 min{Enter}");
    expect(edited(props)?.times).toEqual([{ name: "WAIT_TIME", value_ms: 180_000 }]);
    expect(edited(props)?.rungs[0]).toMatchObject({ block: { preset_ms: "WAIT_TIME" } });
  });

  it("edits a rung's comment, never to nothing", async () => {
    const props = show({ selection: { rung: "delay", path: "" } });
    const field = screen.getByRole("textbox", { name: "Comment delay" });
    await userEvent.clear(field);
    await userEvent.tab();
    expect(screen.getByRole("alert")).toHaveTextContent("Say what the rung is for.");
    await userEvent.type(field, "Hold{Enter}");
    expect(edited(props)?.rungs[0].comment).toBe("Hold");
  });

  it("offers nothing for a coil", () => {
    show({ selection: { rung: "delay", path: "outputs[0]" } });
    expect(screen.getByText("Ask the agent, or edit the ST, to change this.")).toBeVisible();
  });

  it("says why it is off", () => {
    show({ disabledReason: "Archived projects are read-only." });
    expect(screen.getByText("Archived projects are read-only.")).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("does not save a ladder with problems", () => {
    show({ edits: 2, faults: [{ rung: "delay", path: "block", message: "Too long" }] });
    expect(screen.getByText(/2 edits not saved/)).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("delay: Too long");
    expect(screen.getByRole("button", { name: "Save version" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Discard" })).toBeEnabled();
  });
});
