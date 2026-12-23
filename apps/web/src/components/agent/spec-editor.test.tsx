import type { IoSpec } from "@aiplc/ts-contracts";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SpecEditor, type SpecEditorProps } from "./spec-editor";
import { CONVEYOR } from "./spec-fixture";
import { specProblems } from "./spec-model";

afterEach(cleanup);

const seen = vi.fn<(spec: IoSpec) => void>();

/** Holds the draft, as `SpecSync` does. */
function Editor({ start = CONVEYOR, ...props }: { start?: IoSpec } & Partial<SpecEditorProps>) {
  const [spec, setSpec] = useState(start);
  return (
    <SpecEditor
      spec={spec}
      readOnly={false}
      plantName={null}
      problems={specProblems(spec)}
      onEdit={(change) =>
        setSpec((now) => {
          const next = change(now);
          seen(next);
          return next;
        })
      }
      {...props}
    />
  );
}

const last = () => seen.mock.lastCall![0];
const box = (name: string) => screen.getByRole("textbox", { name });

describe("SpecEditor", () => {
  it("adds an input on a free address and removes it again", () => {
    render(<Editor />);
    fireEvent.click(screen.getByRole("button", { name: "Add input" }));
    expect(last().io).toHaveLength(4);
    expect(last().io[3]).toMatchObject({ direction: "input", type: "BOOL", address: 2 });
    const rows = within(screen.getByRole("table", { name: "Inputs" })).getAllByRole("button");
    fireEvent.click(rows.at(-1)!);
    expect(last().io).toEqual(CONVEYOR.io);
  });

  it("keeps an address that is not one on screen, marked, and never as a valid address", () => {
    render(<Editor />);
    fireEvent.change(box("Address of MOTOR"), { target: { value: "%QX" } });
    expect(last().io[2]!.address).toBe(-1);
    const cell = box("Address of MOTOR");
    expect(cell).toHaveValue("%QX");
    expect(cell).toHaveAttribute("aria-invalid", "true");
    expect(cell).toHaveAccessibleDescription(/./);
    fireEvent.change(cell, { target: { value: "%QX0.5" } });
    expect(last().io[2]!.address).toBe(5);
    expect(box("Address of MOTOR")).not.toHaveAttribute("aria-invalid");
  });

  it("marks two points on one address", () => {
    render(<Editor />);
    fireEvent.change(box("Address of ESTOP"), { target: { value: "%IX0.0" } });
    expect(document.querySelectorAll('[data-problem$=".address"]').length).toBeGreaterThan(0);
  });

  it("renames a tag where it is used", () => {
    render(<Editor />);
    fireEvent.change(box("Tag of %QX0.0"), { target: { value: "belt" } });
    expect(last().assertions[0]!.expression).toBe("eventually(BELT, within: 1s) after START");
  });

  /** Choose an option of a select with the keyboard, as jsdom has no pointer capture. */
  const choose = (name: string, option: string) => {
    fireEvent.keyDown(screen.getByRole("combobox", { name }), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
  };

  it("makes any digital input normally closed, and clears it again", () => {
    render(<Editor />);
    choose("Role of START", "Normally closed, 0 pressed");
    expect(last().io[0]).toEqual({ ...CONVEYOR.io[0], active: "low" });
    choose("Role of START", "Normal");
    expect(last().io[0]).toEqual(CONVEYOR.io[0]);
  });

  it("clears the polarity when the input becomes analog", () => {
    render(<Editor />);
    choose("Role of START", "Normally closed, 0 pressed");
    choose("Type of START", "Analog");
    expect(last().io[0]).toMatchObject({ tag: "START", type: "INT" });
    expect(last().io[0]).not.toHaveProperty("active");
    expect(screen.queryByRole("combobox", { name: "Role of START" })).toBeNull();
  });

  it("says a plant's input is normally closed, read-only", () => {
    const io = CONVEYOR.io.map((p, i) => (i ? p : { ...p, active: "low" as const }));
    render(<Editor start={{ ...CONVEYOR, io }} plantName="Wastewater treatment" />);
    expect(screen.getByText("Normally closed, 0 pressed")).toBeVisible();
  });

  it("removes an open question only when asked", () => {
    render(<Editor start={{ ...CONVEYOR, open_questions: ["Which voltage?"] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove question 1" }));
    expect(last().open_questions).toEqual([]);
  });

  it("keeps the plant's I/O read-only, and the rest editable", () => {
    render(<Editor plantName="Tank fill and drain" />);
    expect(screen.getAllByText("From Tank fill and drain")).toHaveLength(3);
    expect(screen.queryByRole("textbox", { name: /^(Tag|Address|Description) of/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Add (input|output|interlock)/ })).toBeNull();
    expect(screen.getByText(/judges that plant's own checks and faults, not these/)).toBeVisible();
    fireEvent.change(box("Step 1"), { target: { value: "Fill." } });
    expect(last().steps).toEqual(["Fill."]);
  });

  it("has no control at all when read-only", () => {
    render(<Editor readOnly />);
    for (const role of ["textbox", "button", "combobox"]) {
      expect(screen.queryAllByRole(role)).toEqual([]);
    }
    expect(screen.getByText("Starts promptly")).toBeVisible();
  });
});
