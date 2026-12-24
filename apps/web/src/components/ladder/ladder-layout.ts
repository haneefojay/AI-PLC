import type { LadderBlock, LadderLogic, LadderOutput, LadderRung } from "@aiplc/ts-contracts";

import {
  comparedText,
  findElement,
  isTimer,
  NO_TIMES,
  type NamedTimes,
  outerItems,
  secondPin,
  timeWords,
  type ElementPath,
  type RungElement,
} from "./ladder-model";

/**
 * Where everything in a rung is drawn: a pure function of the rung and the width there is. Units are
 * CSS pixels at 100 % zoom; the rails are the left and right edges of the drawing.
 *
 * Conditions run from the left rail, the outputs sit against the right rail and a block sits just
 * before them. A rung that does not fit wraps between the items of its outer series.
 */

/** Advance of a mono character at the diagram's 11 px label size, rounded up. */
export const CHAR = 6.7;
/** Text size of the labels, so the drawing and the measuring agree. */
export const LABEL_SIZE = 11;

const PAD = 18; // Clear wire between a rail and the first element.
const JOIN = 12; // Wire on each side of a parallel branch.
const TEXT_GAP = 18; // Clear space around a label.
const MIN_W = 68;
const UP = 32; // From a wire up to the top of the label above it.
const DOWN = 30; // From a wire down to the bottom of the text below it.
const ROW = 15; // A row of pins inside a block.
const BLOCK_UP = 40; // From a block's first pin up to the top of its name.
const LINE_GAP = 6;
const TURN = 26; // Room for the arrow where a rung wraps.
const ST_LINE = 16;

/** Which power a wire carries: `in` or `out` of these elements, on if any is. None: the rail. */
export interface WireSource {
  side: "in" | "out" | "conditions" | "outputs";
  paths: ElementPath[];
}

export interface Wire {
  d: string;
  source: WireSource;
}

export interface ElementBox {
  element: RungElement;
  /** The area that is selected, focused and pointed at. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The height of the wire through the element. */
  wire: number;
  /** For a block, the rows of its pins, from top to bottom. */
  pins?: { left?: string; right?: string; value?: "ET" | "CV"; y: number }[];
}

/** Where a wrapped rung stops at the right (`out`) and goes on at the left (`in`). */
export interface Turn {
  kind: "out" | "in";
  number: number;
  x: number;
  y: number;
  source: WireSource;
}

export interface RungLayout {
  width: number;
  height: number;
  wires: Wire[];
  elements: ElementBox[];
  turns: Turn[];
  /** The text of an ST block, already broken to fit. */
  st: { x: number; y: number; width: number; height: number; lines: string[] } | null;
}

interface Size {
  width: number;
  up: number;
  down: number;
}

const textWidth = (...texts: string[]) => Math.max(...texts.map((t) => t.length)) * CHAR;

function measure(logic: LadderLogic, times: NamedTimes): Size {
  switch (logic.type) {
    case "series": {
      const sizes = logic.items.map((item) => measure(item, times));
      return {
        width: sizes.reduce((sum, s) => sum + s.width, 0),
        up: Math.max(...sizes.map((s) => s.up)),
        down: Math.max(...sizes.map((s) => s.down)),
      };
    }
    case "parallel": {
      const sizes = logic.items.map((item) => measure(item, times));
      const height = sizes.reduce((sum, s) => sum + s.up + s.down, 0);
      return {
        width: Math.max(...sizes.map((s) => s.width)) + 2 * JOIN,
        up: sizes[0].up,
        down: height - sizes[0].up,
      };
    }
    case "compare": {
      const inner = textWidth(
        logic.left,
        comparedText(logic.left, logic.right, times),
        "00000 >= 00000",
      );
      return { width: inner + 16 + TEXT_GAP, up: 14, down: 62 };
    }
    default:
      return { width: Math.max(MIN_W, textWidth(logic.tag) + TEXT_GAP), up: UP, down: DOWN };
  }
}

function measureOutput(output: LadderOutput): Size {
  if (output.type === "move") {
    return {
      width: textWidth(`IN ${output.value}`, `OUT ${output.tag}`) + 16 + TEXT_GAP,
      up: 18,
      down: 62,
    };
  }
  return { width: Math.max(MIN_W, textWidth(output.tag) + TEXT_GAP), up: UP, down: DOWN };
}

export function blockPreset(block: LadderBlock, times: NamedTimes): string {
  return isTimer(block) ? timeWords(block.preset_ms, times) : String(block.preset);
}

function blockWidth(block: LadderBlock, times: NamedTimes): number {
  // Room for the longest elapsed time or count that can be shown, so the box never changes size.
  const second = isTimer(block) ? "ET 86400.00 s" : "CV 32767";
  const preset = `${isTimer(block) ? "PT" : "PV"} ${blockPreset(block, times)}`;
  return textWidth(block.name, second, preset) + 16;
}

class Canvas {
  readonly wires: Wire[] = [];
  readonly elements: ElementBox[] = [];
  readonly turns: Turn[] = [];

  constructor(
    private readonly rung: LadderRung,
    private readonly times: NamedTimes,
  ) {}

  wire(d: string, side: WireSource["side"], paths: ElementPath[] = []) {
    this.wires.push({ d, source: { side, paths } });
  }

  element(path: ElementPath, box: Omit<ElementBox, "element">) {
    this.elements.push({ ...box, element: findElement(this.rung, path)! });
  }

  /** Draws a condition from `x` along `wire`, `width` wide. */
  logic(logic: LadderLogic, path: ElementPath, x: number, wire: number, width: number) {
    if (logic.type === "series") {
      let at = x;
      logic.items.forEach((item, i) => {
        const w = measure(item, this.times).width;
        this.logic(item, `${path}.items[${i}]`, at, wire, w);
        at += w;
      });
      if (at < x + width) this.wire(`M${at} ${wire}H${x + width}`, "out", [path]);
      return;
    }
    if (logic.type === "parallel") {
      const left = x + JOIN / 2;
      const right = x + width - JOIN / 2;
      const inner = width - 2 * JOIN;
      const paths = logic.items.map((_, i) => `${path}.items[${i}]`);
      this.wire(`M${x} ${wire}H${left}`, "in", [path]);
      this.wire(`M${right} ${wire}H${x + width}`, "out", [path]);
      let y = wire;
      logic.items.forEach((item, i) => {
        const size = measure(item, this.times);
        if (i > 0) {
          const above = y;
          y += measure(logic.items[i - 1], this.times).down + size.up;
          this.wire(`M${left} ${above}V${y}`, "in", [path]);
          // Power from the lower branches flows up to the first one.
          this.wire(`M${right} ${y}V${above}`, "out", paths.slice(i));
        }
        this.wire(`M${left} ${y}H${x + JOIN}`, "in", [paths[i]]);
        this.logic(item, paths[i], x + JOIN, y, inner);
        this.wire(`M${x + JOIN + inner} ${y}H${right}`, "out", [paths[i]]);
      });
      return;
    }
    const size = measure(logic, this.times);
    this.element(path, {
      x,
      y: wire - size.up,
      width: size.width,
      height: size.up + size.down,
      wire,
    });
    if (size.width < width) this.wire(`M${x + size.width} ${wire}H${x + width}`, "out", [path]);
  }

  /**
   * Draws conditions from the left rail to `end`, wrapping so that every line but the last stays
   * inside `full`. The last line keeps `lastUp` free above its wire, for what follows on it.
   * Returns the wire of the last line and the bottom of the drawing.
   */
  conditions(
    logic: LadderLogic,
    path: ElementPath,
    top: number,
    full: number,
    end: number,
    lastUp = 0,
  ): { wire: number; bottom: number } {
    const lines = wrap(logic, path, full, end, this.times);
    let y = top;
    let wire = 0;
    lines.forEach((line, n) => {
      const ups = line.map((item) => item.size.up);
      const up = Math.max(n === lines.length - 1 ? lastUp : 0, ...ups);
      wire = y + up;
      const first = line[0].path;
      const last = line[line.length - 1].path;
      let x = PAD;
      if (n === 0) this.wire(`M0 ${wire}H${x}`, "in", [first]);
      else {
        x += TURN;
        this.wire(`M${TURN - 6} ${wire}H${x}`, "in", [first]);
        this.turns.push({
          kind: "in",
          number: n,
          x: 4,
          y: wire,
          source: { side: "in", paths: [first] },
        });
      }
      for (const item of line) {
        this.logic(item.logic, item.path, x, wire, item.size.width);
        x += item.size.width;
      }
      if (n === lines.length - 1) {
        this.wire(`M${x} ${wire}H${end}`, "out", [last]);
      } else {
        const out = { side: "out" as const, paths: [last] };
        this.wire(`M${x} ${wire}H${x + 10}`, "out", [last]);
        this.turns.push({ kind: "out", number: n + 1, x: x + 10, y: wire, source: out });
      }
      y = wire + Math.max(...line.map((item) => item.size.down)) + LINE_GAP;
    });
    return { wire, bottom: y - LINE_GAP };
  }
}

interface WrappedItem {
  logic: LadderLogic;
  path: ElementPath;
  size: Size;
}

function wrap(
  logic: LadderLogic,
  path: ElementPath,
  full: number,
  end: number,
  times: NamedTimes,
): WrappedItem[][] {
  const items = outerItems(logic, path).map((item) => ({
    ...item,
    size: measure(item.logic, times),
  }));
  const total = (line: WrappedItem[]) => line.reduce((sum, item) => sum + item.size.width, 0);
  const lines: WrappedItem[][] = [[]];
  for (const item of items) {
    const line = lines[lines.length - 1];
    const start = PAD + (lines.length > 1 ? TURN : 0);
    if (line.length && start + total(line) + item.size.width + TURN > full) lines.push([item]);
    else line.push(item);
  }
  // The last line must also leave room for what follows it.
  const last = lines[lines.length - 1];
  if (last.length > 1 && PAD + (lines.length > 1 ? TURN : 0) + total(last) > end) {
    lines.push([last.pop()!]);
  }
  return lines;
}

/** The narrowest drawing in which no single element is cut. */
function minimumWidth(rung: LadderRung, times: NamedTimes): number {
  if (rung.kind === "st") return 240;
  const tail = tailWidth(rung, times);
  const conditions = [rung.logic, rung.block ? secondPin(rung.block)?.logic : null]
    .filter((logic): logic is LadderLogic => Boolean(logic))
    .flatMap((logic) => outerItems(logic, "").map((item) => measure(item.logic, times).width));
  return PAD + TURN + Math.max(0, ...conditions) + tail;
}

/** The block and the outputs, with the wires around them, up to the right rail. */
function tailWidth(rung: Extract<LadderRung, { kind: "logic" }>, times: NamedTimes): number {
  const outputs = rung.outputs ?? [];
  const block = rung.block ? blockWidth(rung.block, times) + PAD : 0;
  const widest = outputs.length ? Math.max(...outputs.map((o) => measureOutput(o).width)) : 0;
  return block + (outputs.length ? widest + PAD + (outputs.length > 1 ? JOIN : 0) : 0);
}

/** The width at which no rung wraps: what "Fit width" zooms to. */
export function naturalWidth(rung: LadderRung, times: NamedTimes = NO_TIMES): number {
  if (rung.kind === "st") return minimumWidth(rung, times);
  const logic = [rung.logic, rung.block ? secondPin(rung.block)?.logic : null]
    .filter((l): l is LadderLogic => Boolean(l))
    .map((l) => measure(l, times).width);
  return Math.ceil(PAD + Math.max(0, ...logic) + TURN + tailWidth(rung, times));
}

function breakText(text: string, columns: number): string[] {
  const lines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    let rest = line;
    while (rest.length > columns) {
      const space = rest.lastIndexOf(" ", columns);
      const cut = space > columns / 2 ? space : columns;
      lines.push(rest.slice(0, cut));
      rest = `  ${rest.slice(cut).trimStart()}`;
    }
    lines.push(rest);
  }
  return lines;
}

export function layoutRung(
  rung: LadderRung,
  available: number,
  times: NamedTimes = NO_TIMES,
): RungLayout {
  const width = Math.ceil(Math.max(available, minimumWidth(rung, times)));
  const canvas = new Canvas(rung, times);

  if (rung.kind === "st") {
    const box = { x: PAD, y: 6, width: width - 2 * PAD };
    const lines = breakText(rung.st, Math.floor((box.width - 20) / CHAR));
    const height = 24 + lines.length * ST_LINE + 8;
    const wire = 18;
    canvas.wire(`M0 ${wire}H${PAD}`, "conditions");
    canvas.wire(`M${width - PAD} ${wire}H${width}`, "conditions");
    return {
      width,
      height: height + 14,
      wires: canvas.wires,
      elements: [],
      turns: [],
      st: { ...box, height, lines },
    };
  }

  const outputs = rung.outputs ?? [];
  const outputSizes = outputs.map(measureOutput);
  const tail = width - tailWidth(rung, times);

  const lastUp = Math.max(outputSizes[0]?.up ?? 0, rung.block ? BLOCK_UP : 0);

  // Conditions, down to the wire that carries the block and the first output.
  let wire = lastUp;
  let bottom = wire + DOWN;
  if (rung.logic) {
    ({ wire, bottom } = canvas.conditions(rung.logic, "logic", 0, width, tail, lastUp));
  } else {
    canvas.wire(`M0 ${wire}H${tail}`, "conditions");
  }

  let x = tail;
  if (rung.block) {
    const { block } = rung;
    const w = blockWidth(block, times);
    const timer = isTimer(block);
    const pins: NonNullable<ElementBox["pins"]> = [
      { left: timer ? "IN" : block.type === "ctu" ? "CU" : "CD", right: "Q", y: wire },
      { left: `${timer ? "PT" : "PV"} ${blockPreset(block, times)}`, y: wire + ROW },
      { value: timer ? "ET" : "CV", y: wire + 2 * ROW },
    ];
    const second = secondPin(block);
    if (second) {
      const from = Math.max(bottom + LINE_GAP, wire + 2 * ROW + 6);
      const reset = canvas.conditions(second.logic, second.path, from, x, x);
      pins.push({ left: second.pin, y: reset.wire });
      bottom = reset.bottom;
    }
    const lowest = pins[pins.length - 1].y;
    const top = wire - BLOCK_UP;
    canvas.element("block", {
      x,
      y: top,
      width: w,
      height: lowest + 11 - top,
      wire,
      pins,
    });
    bottom = Math.max(bottom, lowest + 14);
    x += w;
    if (outputs.length) canvas.wire(`M${x} ${wire}H${x + PAD}`, "outputs");
    x += PAD;
  }

  if (outputs.length) {
    const many = outputs.length > 1;
    const start = many ? x + JOIN : x;
    if (many) canvas.wire(`M${x} ${wire}H${x + JOIN / 2}`, "outputs");
    let y = wire;
    outputs.forEach((_, i) => {
      const size = outputSizes[i];
      if (i > 0) {
        const above = y;
        y += outputSizes[i - 1].down + size.up;
        canvas.wire(`M${x + JOIN / 2} ${above}V${y}`, "outputs");
      }
      if (many) canvas.wire(`M${x + JOIN / 2} ${y}H${start}`, "outputs");
      canvas.element(`outputs[${i}]`, {
        x: start,
        y: y - size.up,
        width: size.width,
        height: size.up + size.down,
        wire: y,
      });
      canvas.wire(`M${start + size.width} ${y}H${width}`, "outputs");
    });
    bottom = Math.max(bottom, y + outputSizes[outputs.length - 1].down);
  }

  return {
    width,
    height: Math.ceil(bottom + 6),
    wires: canvas.wires,
    elements: canvas.elements,
    turns: canvas.turns,
    st: null,
  };
}
