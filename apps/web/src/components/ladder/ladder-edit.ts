import type { LadderLogic, LadderModel, LadderRung } from "@aiplc/ts-contracts";

import {
  elementOfProblem,
  findElement,
  isTimer,
  namedTimes,
  rungElements,
  timeOf,
  type ElementPath,
  type RungElement,
} from "./ladder-model";
import type { StripLine } from "./st-strip";

/**
 * The light edits of a ladder (design spec §15.6): a contact's type, a timer or counter preset, a
 * named time and a rung's comment. Each returns a new model; the structure, the tags and the values never change.
 */

/** Longest preset of `ladder.v1`, 24 hours, and largest count (an INT). */
export const MAX_PRESET_MS = 86_400_000;
export const MAX_COUNT = 32_767;
export const MAX_COMMENT = 200;

function editRung(
  model: LadderModel,
  id: string,
  edit: (rung: LadderRung) => LadderRung,
): LadderModel {
  return { ...model, rungs: model.rungs.map((rung) => (rung.id === id ? edit(rung) : rung)) };
}

function mapLogic(
  logic: LadderLogic,
  path: ElementPath,
  target: ElementPath,
  edit: (logic: LadderLogic) => LadderLogic,
): LadderLogic {
  if (path === target) return edit(logic);
  if (logic.type !== "series" && logic.type !== "parallel") return logic;
  return {
    ...logic,
    items: logic.items.map((item, i) => mapLogic(item, `${path}.items[${i}]`, target, edit)),
  };
}

export function setContact(
  model: LadderModel,
  rungId: string,
  path: ElementPath,
  type: "no" | "nc",
): LadderModel {
  const edit = (logic: LadderLogic): LadderLogic =>
    logic.type === "no" || logic.type === "nc" ? { ...logic, type } : logic;
  return editRung(model, rungId, (rung) => {
    if (rung.kind === "st") return rung;
    const { block } = rung;
    return {
      ...rung,
      logic: rung.logic ? mapLogic(rung.logic, "logic", path, edit) : rung.logic,
      block:
        block?.type === "ctu"
          ? { ...block, reset: mapLogic(block.reset, "block.reset", path, edit) }
          : block?.type === "ctd"
            ? { ...block, load: mapLogic(block.load, "block.load", path, edit) }
            : block,
    };
  });
}

/** A timer's preset in milliseconds, or a counter's in counts. */
export function setPreset(model: LadderModel, rungId: string, preset: number): LadderModel {
  return editRung(model, rungId, (rung) => {
    if (rung.kind === "st" || !rung.block) return rung;
    return {
      ...rung,
      block: isTimer(rung.block) ? { ...rung.block, preset_ms: preset } : { ...rung.block, preset },
    };
  });
}

/** Changes a named time everywhere it is used. */
export function setTime(model: LadderModel, name: string, value_ms: number): LadderModel {
  const times = (model.times ?? []).map((t) => (t.name === name ? { ...t, value_ms } : t));
  return { ...model, times };
}

/** The named times whose value differs from the saved ladder. */
export function editedTimes(saved: LadderModel, model: LadderModel): ReadonlySet<string> {
  const now = namedTimes(model);
  return new Set(
    [...namedTimes(saved)].filter(([name, ms]) => now.get(name) !== ms).map(([n]) => n),
  );
}

/** The rungs that use a named time. */
export function rungsWithTime(model: LadderModel, name: string): string[] {
  const uses = (rung: LadderRung) => rungElements(rung).some((e) => timeOf(e) === name);
  return model.rungs.filter(uses).map((rung) => rung.id);
}

export function setComment(model: LadderModel, rungId: string, comment: string): LadderModel {
  return editRung(model, rungId, (rung) => ({ ...rung, comment }));
}

function changed(a: RungElement, b: RungElement | null): boolean {
  if (!b || a.kind !== b.kind) return true;
  if (a.kind === "logic") return a.item.type !== b.item.type;
  if (a.kind === "output" || b.kind !== "block") return false;
  return isTimer(a.item)
    ? !isTimer(b.item) || a.item.preset_ms !== b.item.preset_ms
    : isTimer(b.item) || a.item.preset !== b.item.preset;
}

/** What differs from the saved ladder, by rung. The empty path is the rung's comment. */
export function editedElements(
  saved: LadderModel,
  model: LadderModel,
): ReadonlyMap<string, readonly ElementPath[]> {
  const edits = new Map<string, readonly ElementPath[]>();
  if (saved === model) return edits;
  const times = editedTimes(saved, model);
  for (const rung of saved.rungs) {
    const now = model.rungs.find((r) => r.id === rung.id);
    if (!now || (now === rung && !times.size)) continue;
    const paths: ElementPath[] = rung.comment === now.comment ? [] : [""];
    for (const element of times.size ? rungElements(rung) : []) {
      if (times.has(timeOf(element) ?? "")) paths.push(element.path);
    }
    if (rung.kind !== "st") {
      const from = rung.block ? findElement(rung, "block") : null;
      if (from && changed(from, findElement(now, "block"))) paths.push("block");
      paths.push(...changedContacts(rung, now));
    }
    if (paths.length) edits.set(rung.id, paths);
  }
  return edits;
}

/** How many edits there are. A named time is one edit, however many rungs use it. */
export function countEdits(saved: LadderModel, model: LadderModel): number {
  const times = editedTimes(saved, model);
  let count = times.size;
  for (const [id, paths] of editedElements(saved, model)) {
    const rung = saved.rungs.find((r) => r.id === id)!;
    count += paths.filter((path) => {
      const element = path ? findElement(rung, path) : null;
      return !element || !times.has(timeOf(element) ?? "");
    }).length;
  }
  return count;
}

function changedContacts(from: LadderRung, to: LadderRung): ElementPath[] {
  const paths: ElementPath[] = [];
  const walk = (a: LadderLogic, b: LadderLogic, path: ElementPath) => {
    if ("items" in a && "items" in b) {
      a.items.forEach((item, i) => walk(item, b.items[i], `${path}.items[${i}]`));
    } else if (a.type !== b.type) paths.push(path);
  };
  if (from.kind === "st" || to.kind === "st") return paths;
  if (from.logic && to.logic) walk(from.logic, to.logic, "logic");
  if (from.block?.type === "ctu" && to.block?.type === "ctu")
    walk(from.block.reset, to.block.reset, "block.reset");
  if (from.block?.type === "ctd" && to.block?.type === "ctd")
    walk(from.block.load, to.block.load, "block.load");
  return paths;
}

const TIME_UNITS: Record<string, number> = { ms: 1, s: 1000, min: 60_000, h: 3_600_000 };

/** A duration as it is typed, in the largest unit that keeps it short: 1500 ms is "1.5 s". */
export function timeText(ms: number): string {
  const short = (size: number) => ms >= size && Number.isInteger((ms / size) * 100);
  const [unit, size] = Object.entries(TIME_UNITS).findLast(([, n]) => short(n)) ?? ["ms", 1];
  return `${ms / size} ${unit}`;
}

/** The preset typed, or the reason it cannot be one. */
export function parseTime(text: string): number | string {
  const match = /^(\d+(?:[.,]\d+)?)\s*(ms|s|min|h)$/i.exec(text.trim());
  if (!match) return "Write a number with ms, s, min or h, for example 1.5 s.";
  const ms = Math.round(Number(match[1].replace(",", ".")) * TIME_UNITS[match[2].toLowerCase()]);
  if (ms < 1) return "At least 1 ms.";
  return ms > MAX_PRESET_MS ? "At most 24 h." : ms;
}

export function parseCount(text: string): number | string {
  const value = /^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN;
  if (Number.isNaN(value) || value < 1) return "Write a whole number, 1 or more.";
  return value > MAX_COUNT ? `At most ${MAX_COUNT}.` : value;
}

/** The line that declares a named time in the ST of the ladder compiler. */
export function timeLine(source: string, name: string): number {
  return source.split("\n").findIndex((line) => line.startsWith(`    ${name} : TIME := `)) + 1;
}

export interface LadderFault {
  rung: string | null;
  path: ElementPath;
  message: string;
}

/** The problems of a refused ladder, from the error's `details` (ladder-model.md §5). */
export function faultsOf(
  model: LadderModel,
  details: readonly Record<string, unknown>[] | null,
): LadderFault[] {
  return (details ?? []).flatMap((detail) => {
    const message = typeof detail.message === "string" ? detail.message : null;
    if (!message) return [];
    const rung = model.rungs.find((r) => r.id === detail.rung);
    const path = typeof detail.path === "string" ? detail.path : "";
    return [{ rung: rung?.id ?? null, path: rung ? elementOfProblem(rung, path) : "", message }];
  });
}

/** A rung's lines before and after an edit, as in the Changes view: what stays, `−` and `+`. */
export function changedLines(
  before: { source: string; from: number; to: number },
  after: { source: string; from: number; to: number },
): StripLine[] {
  const cut = (at: typeof before) => at.source.split("\n").slice(at.from - 1, at.to);
  const a = cut(before);
  const b = cut(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const same = (i: number): StripLine => ({ number: after.from + i, text: b[i] });
  return [
    ...b.slice(0, head).map((_, i) => same(i)),
    ...a
      .slice(head, a.length - tail)
      .map((text): StripLine => ({ number: null, text, change: "removed" })),
    ...b
      .slice(head, b.length - tail)
      .map((text, i): StripLine => ({ number: after.from + head + i, text, change: "added" })),
    ...(tail ? b.slice(-tail) : []).map((_, i) => same(b.length - tail + i)),
  ];
}
