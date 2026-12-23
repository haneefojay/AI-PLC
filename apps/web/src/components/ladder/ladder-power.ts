import type { LadderLogic, LadderRung } from "@aiplc/ts-contracts";

import { secondPin, type ElementPath } from "./ladder-model";

/**
 * Power flow from recorded values, by the rules of `ladder.v1` §2.
 *
 * Values are only ever recorded ones. A value that was not recorded is `null`, and what depends on
 * it is `unknown`: it is never taken as off (ADR-0019). An unknown contact in series with one that
 * is off is still off, and in parallel with one that is on is still on, because its value cannot
 * change the result.
 */
export type Power = "on" | "off" | "unknown";

/** Reads a recorded value: a tag, a variable, `T1.Q`, `T1.ET` or `C1.CV`; null if not recorded. */
export type ReadValue = (ref: string) => boolean | number | null;

export interface ElementPower {
  /** Power arriving at the element. */
  in: Power;
  /** Whether the element itself passes power. For a coil: the recorded state of its tag. */
  pass: Power;
  /** Power leaving it. */
  out: Power;
}

export interface RungPower {
  elements: ReadonlyMap<ElementPath, ElementPower>;
  /** Power at the end of the conditions, before the block (`power` in the shared vectors). */
  conditions: Power;
  /** Power that reaches the outputs: the block's recorded `Q`, or the conditions. */
  outputs: Power;
}

export function both(a: Power, b: Power): Power {
  if (a === "off" || b === "off") return "off";
  return a === "on" && b === "on" ? "on" : "unknown";
}

export function either(a: Power, b: Power): Power {
  if (a === "on" || b === "on") return "on";
  return a === "off" && b === "off" ? "off" : "unknown";
}

const power = (on: boolean): Power => (on ? "on" : "off");

function boolState(value: boolean | number | null): Power {
  return typeof value === "boolean" ? power(value) : "unknown";
}

function compare(op: string, left: number, right: number): boolean {
  switch (op) {
    case "=":
      return left === right;
    case "<>":
      return left !== right;
    case "<":
      return left < right;
    case "<=":
      return left <= right;
    case ">":
      return left > right;
    default:
      return left >= right;
  }
}

/** Whether one contact or comparison passes power with the recorded values. */
function passes(logic: Exclude<LadderLogic, { items: unknown }>, read: ReadValue): Power {
  if (logic.type === "compare") {
    const left = read(logic.left);
    const right = typeof logic.right === "string" ? read(logic.right) : logic.right;
    if (typeof left !== "number" || typeof right !== "number") return "unknown";
    return power(compare(logic.op, left, right));
  }
  const state = boolState(read(logic.tag));
  if (state === "unknown" || logic.type === "no") return state;
  return state === "on" ? "off" : "on";
}

function follow(
  logic: LadderLogic,
  path: ElementPath,
  arriving: Power,
  read: ReadValue,
  elements: Map<ElementPath, ElementPower>,
): Power {
  let out: Power;
  if (logic.type === "series") {
    out = arriving;
    logic.items.forEach((item, i) => {
      out = follow(item, `${path}.items[${i}]`, out, read, elements);
    });
    elements.set(path, { in: arriving, pass: out, out });
  } else if (logic.type === "parallel") {
    out = logic.items
      .map((item, i) => follow(item, `${path}.items[${i}]`, arriving, read, elements))
      .reduce(either);
    elements.set(path, { in: arriving, pass: out, out });
  } else {
    const pass = passes(logic, read);
    out = both(arriving, pass);
    elements.set(path, { in: arriving, pass, out });
  }
  return out;
}

export function rungPower(rung: LadderRung, read: ReadValue): RungPower {
  const elements = new Map<ElementPath, ElementPower>();
  if (rung.kind === "st") return { elements, conditions: "on", outputs: "on" };

  const conditions = rung.logic ? follow(rung.logic, "logic", "on", read, elements) : "on";
  let outputs = conditions;
  if (rung.block) {
    const second = secondPin(rung.block);
    if (second) follow(second.logic, second.path, "on", read, elements);
    outputs = boolState(read(`${rung.block.name}.Q`));
    elements.set("block", { in: conditions, pass: outputs, out: outputs });
  }
  (rung.outputs ?? []).forEach((output, i) => {
    const pass = output.type === "move" ? outputs : boolState(read(output.tag));
    elements.set(`outputs[${i}]`, { in: outputs, pass, out: outputs });
  });
  return { elements, conditions, outputs };
}
