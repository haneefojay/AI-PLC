import type { LadderLogic, LadderModel, ProgramLadder } from "@aiplc/ts-contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import mixer from "../../../e2e/fixtures/ladder/batch-mixer.json";
import every from "../../../e2e/fixtures/ladder/every-element.json";
import motor from "../../../e2e/fixtures/ladder/motor-start-stop.json";
import tank from "../../../e2e/fixtures/ladder/tank-fill-drain.json";

import { LadderDiagram, type LadderDiagramProps } from "./ladder-diagram";
import { layoutRung, naturalWidth } from "./ladder-layout";
import { namedTimes, rungElements, type LadderSelection } from "./ladder-model";
import type { ReadValue } from "./ladder-power";
import { LadderSheet } from "./ladder-print";
import { rungSentence } from "./ladder-words";

const model = (fixture: unknown) => (fixture as ProgramLadder).ladder!;
const EVERY = model(every);
const MOTOR = model(motor);

function Diagram({ onSelect, ...props }: Partial<LadderDiagramProps> & { model: LadderModel }) {
  const [selection, setSelection] = useState<LadderSelection | null>(props.selection ?? null);
  return (
    <LadderDiagram
      label="Ladder of the test program"
      read={null}
      zoom={1}
      onZoom={() => {}}
      {...props}
      selection={selection}
      onSelect={(next) => {
        setSelection(next);
        onSelect?.(next);
      }}
    />
  );
}

const rung = (id: string) => document.querySelector<HTMLElement>(`li[data-rung="${id}"]`)!;
const at = (id: string, path: string) =>
  [...rung(id).querySelectorAll<SVGGElement>("[data-path]")].find((e) => e.dataset.path === path)!;

describe("LadderDiagram", () => {
  it("draws every element of the schema with its name in words", () => {
    render(<Diagram model={EVERY} />);
    for (const r of EVERY.rungs) {
      const drawn = [...rung(r.id).querySelectorAll<SVGGElement>("g[data-path]")];
      expect(drawn.map((e) => e.dataset.path).sort()).toEqual(
        rungElements(r)
          .map((e) => e.path)
          .sort(),
      );
      for (const element of drawn) expect(element.getAttribute("aria-label")).toBeTruthy();
    }
    const types = new Set(
      [...document.querySelectorAll<SVGGElement>("[data-element]")].map((e) => e.dataset.element),
    );
    expect([...types].sort()).toEqual([
      "coil",
      "compare",
      "ctd",
      "ctu",
      "move",
      "nc",
      "no",
      "reset",
      "set",
      "tof",
      "ton",
      "tp",
    ]);
    expect(
      screen.getByRole("button", { name: "STOP_PB, normally closed contact, %IX1.2" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "T_ON, on-delay timer, preset FILL_TIME T#2s" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "C_UP, up counter, preset 5" })).toBeVisible();
    // The ST block is shown as text inside the rung.
    expect(rung("scale_level")).toHaveTextContent("ST block");
    expect(rung("scale_level")).toHaveTextContent(
      "LEVEL_HMI := LIMIT(0, LEVEL * 100 / 27648, 100);",
    );
  });

  it("shows no state at all without power flow", () => {
    render(<Diagram model={MOTOR} />);
    expect(document.querySelectorAll("[data-power]")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "MOTOR, coil, %QX0.0" })).toBeVisible();
  });

  it("draws on, off and not recorded differently, and says which", () => {
    const values: Record<string, boolean> = {
      START_PB: true,
      STOP_PB: false,
      ESTOP: false,
      MOTOR: false,
    };
    const read: ReadValue = (ref) => values[ref] ?? null;
    render(<Diagram model={MOTOR} read={read} />);
    const start = at("run_motor", "logic.items[0].items[0]");
    expect(start).toHaveAccessibleName("START_PB, normally open contact, %IX0.0, on, passes power");
    expect(start.querySelector("path.stroke-energised")).toHaveAttribute("stroke-width", "3");
    const missing = at("run_motor", "logic.items[3]");
    expect(missing).toHaveAccessibleName("FAULT, normally closed contact, %QX0.1, not recorded");
    expect(missing.dataset.power).toBe("unknown");
    expect(missing.querySelector("path[stroke-dasharray]")).not.toBeNull();
    // An element that is off is a solid line, so it cannot be taken for one that was not recorded.
    const off = at("run_motor", "logic.items[0].items[1]");
    expect(off).toHaveAccessibleName("MOTOR, normally open contact, %QX0.0, off, blocks power");
    expect(off.querySelector("path[stroke-dasharray]")).toBeNull();
    const timer = at("feedback_time", "block");
    expect(timer).toHaveAccessibleName(/Q not recorded, ET not recorded$/);
    expect(timer).toHaveTextContent("ET ?");
  });

  it("selects with the pointer and with the keyboard, in one tab stop", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Diagram model={MOTOR} onSelect={onSelect} />);
    expect(document.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    await user.tab();
    expect(document.activeElement).toHaveAccessibleName(/^Rung 1, run_motor/);
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(at("run_motor", "logic.items[0].items[0]"));
    await user.keyboard("{End}{Enter}");
    expect(onSelect).toHaveBeenLastCalledWith({ rung: "run_motor", path: "outputs[0]" });
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(at("feedback_time", "block"));
    expect(document.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    await user.keyboard("{Escape}");
    expect(onSelect).toHaveBeenLastCalledWith(null);
    await user.click(at("fault_latch", "outputs[0]"));
    expect(onSelect).toHaveBeenLastCalledWith({ rung: "fault_latch", path: "outputs[0]" });
    expect(at("fault_latch", "outputs[0]")).toHaveAttribute("aria-pressed", "true");
  });

  it("marks edited elements and shows problems at their rung", () => {
    render(
      <Diagram
        model={MOTOR}
        edited={new Map([["run_motor", ["", "logic.items[1]"]]])}
        problems={new Map([["feedback_time", ["The preset is too long."]]])}
      />,
    );
    expect(at("run_motor", "logic.items[1]")).toHaveTextContent("edited");
    expect(within(rung("run_motor")).getByRole("button", { name: /^Rung 1/ })).toHaveTextContent(
      "edited",
    );
    expect(at("run_motor", "logic.items[2]")).not.toHaveTextContent("edited");
    expect(rung("feedback_time")).toHaveTextContent("The preset is too long.");
  });

  it.each([
    ["motor", motor],
    ["tank", tank],
    ["batch mixer", mixer],
  ])("draws the %s ladder as it did before", (_, fixture) => {
    const { container } = render(
      <LadderSheet
        model={model(fixture)}
        project="Reference"
        version="v1"
        hash={null}
        status="Not verified"
        scripted={null}
      />,
    );
    const drawn = [...container.ownerDocument.querySelectorAll("li[data-rung] svg")].map(
      (svg) => svg.innerHTML,
    );
    expect(drawn.join("\n").replaceAll("><", ">\n<")).toMatchSnapshot();
  });
});

describe("layout", () => {
  const nested = (depth: number): LadderLogic =>
    depth === 0
      ? { type: "no", tag: "A" }
      : {
          type: depth % 2 ? "parallel" : "series",
          items: [nested(depth - 1), { type: "nc", tag: `B${depth}` }],
        };

  const boxes = (r: LadderModel["rungs"][number], width: number) => layoutRung(r, width).elements;

  function expectApart(r: LadderModel["rungs"][number], width: number) {
    const all = boxes(r, width);
    const layout = layoutRung(r, width);
    for (const [i, a] of all.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x + a.width).toBeLessThanOrEqual(layout.width + 0.01);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.y + a.height).toBeLessThanOrEqual(layout.height + 0.01);
      for (const b of all.slice(i + 1)) {
        const apart =
          a.x + a.width <= b.x + 0.01 ||
          b.x + b.width <= a.x + 0.01 ||
          a.y + a.height <= b.y + 0.01 ||
          b.y + b.height <= a.y + 0.01;
        expect(apart, `${r.id}: ${a.element.path} and ${b.element.path} at ${width}`).toBe(true);
      }
    }
  }

  it.each([260, 480, 700, 1000])("never draws two elements over each other at %i px", (width) => {
    for (const fixture of [every, motor, tank, mixer]) {
      for (const r of model(fixture).rungs) expectApart(r, width);
    }
  });

  it("draws eight levels of nesting", () => {
    const r = {
      id: "deep",
      kind: "logic" as const,
      comment: "Deep",
      logic: nested(8),
      outputs: [{ type: "coil" as const, tag: "Y" }],
    };
    expect(boxes(r, 900)).toHaveLength(10);
    expectApart(r, 900);
  });

  it("wraps a long rung between its outer conditions and marks where it goes on", () => {
    const r = {
      id: "long",
      kind: "logic" as const,
      comment: "Long",
      logic: {
        type: "series" as const,
        items: Array.from({ length: 9 }, (_, i) => ({
          type: "no" as const,
          tag: `INTERLOCK_${i}`,
        })),
      },
      outputs: [{ type: "coil" as const, tag: "PUMP" }],
    };
    const narrow = layoutRung(r, 480);
    expect(narrow.width).toBe(480);
    expect(narrow.turns.filter((t) => t.kind === "out").length).toBeGreaterThan(0);
    expect(narrow.turns.filter((t) => t.kind === "in")).toHaveLength(
      narrow.turns.filter((t) => t.kind === "out").length,
    );
    expectApart(r, 480);
    expect(layoutRung(r, naturalWidth(r)).turns).toHaveLength(0);
  });
});

describe("named times", () => {
  it("shows the name with its value, and compares with the value", () => {
    const values: Record<string, boolean | number> = { "T_OFF.ET": 300, "T_ON.Q": false };
    render(<Diagram model={EVERY} read={(ref) => values[ref] ?? null} />);
    expect(at("on_delay", "block")).toHaveTextContent("PT FILL_TIME T#2s");
    const compare = at("pulse", "logic.items[1]");
    expect(compare).toHaveTextContent("PULSE_AFTER T#250ms");
    expect(compare).toHaveTextContent("300 ms >= T#250ms");
    expect(compare.dataset.power).toBe("on");
    expect(compare.getAttribute("aria-label")).toContain(
      "T_OFF.ET is at least PULSE_AFTER T#250ms",
    );
  });
});

describe("words", () => {
  it("says what each rung does", () => {
    const sentence = (id: string) =>
      rungSentence(
        EVERY.rungs.find((r) => r.id === id)!,
        namedTimes(EVERY),
      );
    expect(sentence("run_pump")).toBe(
      "When (START_PB is on or (PUMP is on and AUTO_ON is on)) and STOP_PB is off: PUMP is on and LAMP is on.",
    );
    expect(sentence("on_delay")).toBe(
      "When PUMP is on: on-delay timer T_ON runs, preset FILL_TIME T#2s. When T_ON.Q is on: VALVE_POS takes TARGET.",
    );
    expect(sentence("count_down")).toBe(
      "When it becomes true that T_PULSE.Q is on: down counter C_DOWN counts once, preset 3. When START_PB is on and C_UP.CV is at most 2: C_DOWN is loaded with its preset.",
    );
    expect(sentence("set_target")).toBe("On every scan: TARGET takes 6000.");
  });
});
