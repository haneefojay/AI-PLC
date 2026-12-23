import type {
  LadderBlock,
  LadderIoPoint,
  LadderLogic,
  LadderLogicRung,
  LadderModel,
  LadderRung,
} from "@aiplc/ts-contracts";

/**
 * Helpers over `ladder.v1` (docs/specs/ladder-model.md) shared by the drawing, the power flow, the
 * text equivalent and the edits.
 *
 * An element is named by its path inside its rung, in the form the validator uses for problems:
 * `logic.items[0]`, `block`, `block.reset`, `outputs[1]`. The empty path is the rung itself.
 */
export type ElementPath = string;

/** What is selected in the ladder, the ST strip and the ST view. */
export interface LadderSelection {
  rung: string;
  path: ElementPath;
}

export type TimerBlock = Extract<LadderBlock, { type: "ton" | "tof" | "tp" }>;

export function isTimer(block: LadderBlock): block is TimerBlock {
  return block.type === "ton" || block.type === "tof" || block.type === "tp";
}

/** The conditions of a counter's second pin, with the pin's name and its path. */
export function secondPin(
  block: LadderBlock,
): { pin: "R" | "LD"; logic: LadderLogic; path: ElementPath } | null {
  if (block.type === "ctu") return { pin: "R", logic: block.reset, path: "block.reset" };
  if (block.type === "ctd") return { pin: "LD", logic: block.load, path: "block.load" };
  return null;
}

/** The IEC location of an I/O point: BOOL input 10 is `%IX1.2`, INT output 0 is `%QW0`. */
export function ioLocation(point: LadderIoPoint): string {
  const area = point.direction === "input" ? "I" : "Q";
  return point.type === "BOOL"
    ? `%${area}X${Math.floor(point.address / 8)}.${point.address % 8}`
    : `%${area}W${point.address}`;
}

export function ioLocations(model: LadderModel): ReadonlyMap<string, string> {
  return new Map(model.io.map((point) => [point.tag, ioLocation(point)]));
}

const UNITS: [string, number][] = [
  ["h", 3_600_000],
  ["m", 60_000],
  ["s", 1000],
  ["ms", 1],
];

/** A duration as an IEC time literal: 2000 is `T#2s`, 90500 is `T#1m30s500ms`. */
export function timeLiteral(ms: number): string {
  if (ms === 0) return "T#0s";
  let rest = Math.abs(ms);
  let text = "";
  for (const [unit, size] of UNITS) {
    const count = Math.floor(rest / size);
    if (count) text += `${count}${unit}`;
    rest -= count * size;
  }
  return `T#${ms < 0 ? "-" : ""}${text}`;
}

/** The model's named process times in milliseconds (`ladder.v1` §1). */
export type NamedTimes = ReadonlyMap<string, number>;

export const NO_TIMES: NamedTimes = new Map();

export function namedTimes(model: LadderModel): NamedTimes {
  return new Map((model.times ?? []).map((time) => [time.name, time.value_ms]));
}

/** A duration as shown: `T#2s`, or a named time with its value, `SETTLE_MIN T#2s`. */
export function timeWords(time: string | number, times: NamedTimes): string {
  if (typeof time === "number") return timeLiteral(time);
  const ms = times.get(time);
  return ms === undefined ? time : `${time} ${timeLiteral(ms)}`;
}

/** The right side of a comparison as shown: a timer's elapsed time is compared with a duration. */
export function comparedText(left: string, right: string | number, times: NamedTimes): string {
  return left.endsWith(".ET") ? timeWords(right, times) : String(right);
}

/** The named time an element uses, or null. */
export function timeOf(element: RungElement): string | null {
  const { item } = element;
  if (item.type === "compare") {
    return item.left.endsWith(".ET") && typeof item.right === "string" ? item.right : null;
  }
  return "preset_ms" in item && typeof item.preset_ms === "string" ? item.preset_ms : null;
}

/** Every value a condition reads. A named time is part of the program, not a value it reads. */
export function logicRefs(logic: LadderLogic): string[] {
  switch (logic.type) {
    case "series":
    case "parallel":
      return logic.items.flatMap(logicRefs);
    case "compare":
      return typeof logic.right === "string" && !logic.left.endsWith(".ET")
        ? [logic.left, logic.right]
        : [logic.left];
    default:
      return [logic.tag];
  }
}

/** Every value a rung shows: what it reads, its block's members and what it drives. */
export function rungRefs(rung: LadderRung): string[] {
  if (rung.kind === "st") return [];
  const refs = rung.logic ? logicRefs(rung.logic) : [];
  if (rung.block) {
    const second = secondPin(rung.block);
    if (second) refs.push(...logicRefs(second.logic));
    refs.push(`${rung.block.name}.Q`, `${rung.block.name}.${isTimer(rung.block) ? "ET" : "CV"}`);
  }
  for (const output of rung.outputs ?? []) {
    refs.push(output.tag);
    if (output.type === "move" && typeof output.value === "string") refs.push(output.value);
  }
  return [...new Set(refs)];
}

/** The items of the outer series, or the one element there is. These are where a rung may wrap. */
export function outerItems(
  logic: LadderLogic,
  path: ElementPath,
): { logic: LadderLogic; path: ElementPath }[] {
  return logic.type === "series"
    ? logic.items.map((item, i) => ({ logic: item, path: `${path}.items[${i}]` }))
    : [{ logic, path }];
}

/** Every element of a condition that can be selected, in reading order. */
export function logicElements(
  logic: LadderLogic,
  path: ElementPath,
): { path: ElementPath; logic: Exclude<LadderLogic, { type: "series" | "parallel" }> }[] {
  if (logic.type === "series" || logic.type === "parallel") {
    return logic.items.flatMap((item, i) => logicElements(item, `${path}.items[${i}]`));
  }
  return [{ path, logic }];
}

export type RungElement =
  | {
      kind: "logic";
      path: ElementPath;
      item: Exclude<LadderLogic, { type: "series" | "parallel" }>;
    }
  | { kind: "block"; path: ElementPath; item: LadderBlock }
  | {
      kind: "output";
      path: ElementPath;
      item: NonNullable<LadderLogicRung["outputs"]>[number];
    };

/** Every element of a rung that can be selected, in reading order. An ST rung has none. */
export function rungElements(rung: LadderRung): RungElement[] {
  if (rung.kind === "st") return [];
  const elements: RungElement[] = [];
  const add = (logic: LadderLogic, path: ElementPath) => {
    for (const found of logicElements(logic, path)) {
      elements.push({ kind: "logic", path: found.path, item: found.logic });
    }
  };
  if (rung.logic) add(rung.logic, "logic");
  if (rung.block) {
    const second = secondPin(rung.block);
    if (second) add(second.logic, second.path);
    elements.push({ kind: "block", path: "block", item: rung.block });
  }
  (rung.outputs ?? []).forEach((item, i) =>
    elements.push({ kind: "output", path: `outputs[${i}]`, item }),
  );
  return elements;
}

export function findElement(rung: LadderRung, path: ElementPath): RungElement | null {
  return rungElements(rung).find((element) => element.path === path) ?? null;
}

/**
 * The element a problem belongs to. The validator points at a field (`rungs[2].logic.items[0].tag`,
 * `rungs[2].block.preset`); the element is the longest path that leads there, else the rung.
 */
export function elementOfProblem(rung: LadderRung, problemPath: string): ElementPath {
  const inner = problemPath.replace(/^rungs\[\d+\]\.?/, "");
  let best = "";
  for (const { path } of rungElements(rung)) {
    const inside = inner === path || inner.startsWith(`${path}.`) || inner.startsWith(`${path}[`);
    if (inside && path.length > best.length) best = path;
  }
  return best;
}
