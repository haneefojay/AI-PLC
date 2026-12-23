import type { IoSpec, SpecVersion } from "@aiplc/ts-contracts";

/** Pure rules of the spec review (docs/specs/io-spec.md, design spec §14.3). */

export type SpecPoint = IoSpec["io"][number];
export type SpecAssertion = IoSpec["assertions"][number];
export type TextList = "steps" | "timers" | "assumptions" | "open_questions";

export interface SpecProblem {
  /** Where, as in the API's `location` after `draft`: `io.2.tag`. Empty: the whole spec. */
  path: string;
  message: string;
  /**
   * `save`: the API would refuse the draft, so it is not sent. `confirm`: it can be saved as it
   * is, but not confirmed.
   */
  blocks: "save" | "confirm";
}

const TAG = /^[A-Z][A-Z0-9_]{0,31}$/;

/** `%IX0.1`, `%QW3`: derived from direction, type and address, as the API derives it. */
export function iecAddress(point: Pick<SpecPoint, "direction" | "type" | "address">): string {
  const area = point.direction === "input" ? "I" : "Q";
  return point.type === "BOOL"
    ? `%${area}X${Math.floor(point.address / 8)}.${point.address % 8}`
    : `%${area}W${point.address}`;
}

/**
 * What a digital input is, and which value it reads while pressed: `active` left out reads as
 * high, as in the simulator (plant-format.md §2).
 */
export type InputRole = "none" | "closed" | "estop-low" | "estop-high";

export function inputRole(point: Pick<SpecPoint, "role" | "active">): InputRole {
  if (point.role === "estop") return point.active === "low" ? "estop-low" : "estop-high";
  return point.active === "low" ? "closed" : "none";
}

export function withInputRole(point: SpecPoint, role: InputRole): SpecPoint {
  const { role: _role, active: _active, ...rest } = point;
  if (role === "none") return rest;
  if (role === "closed") return { ...rest, active: "low" };
  return { ...rest, role: "estop", active: role === "estop-high" ? "high" : "low" };
}

/**
 * The point as another type, at the first free address. Role, polarity, use, unit and scale belong
 * to one type only, so none is carried over.
 */
export function withType(spec: IoSpec, point: SpecPoint, type: SpecPoint["type"]): SpecPoint {
  const { tag, description, direction } = point;
  return { ...newPoint(spec, direction, type), tag, description };
}

/** An address as an engineer types it, or null when it does not fit the point. */
export function parseAddress(
  text: string,
  point: Pick<SpecPoint, "direction" | "type">,
): number | null {
  const area = point.direction === "input" ? "I" : "Q";
  const value = text.trim().toUpperCase().replace(/^%/, "");
  if (point.type === "BOOL") {
    const match = /^([IQ])X(\d{1,2})\.([0-7])$/.exec(value);
    const address = match ? Number(match[2]) * 8 + Number(match[3]) : NaN;
    return match?.[1] === area && address <= 63 ? address : null;
  }
  const match = /^([IQ])W(\d{1,2})$/.exec(value);
  return match?.[1] === area && Number(match[2]) <= 31 ? Number(match[2]) : null;
}

function textProblem(value: string, max: number, name: string): string | null {
  if (!value.trim()) return `Write ${name}, or remove the row.`;
  if (value.length > max) return `At most ${max} characters.`;
  return null;
}

/** What is wrong with a draft, before asking the API. The API checks everything again. */
export function specProblems(spec: IoSpec): SpecProblem[] {
  const problems: SpecProblem[] = [];
  const add = (blocks: SpecProblem["blocks"], path: string, message: string | null) => {
    if (message) problems.push({ path, message, blocks });
  };
  const tags = new Map<string, number>();
  const addresses = new Map<string, string>();
  spec.io.forEach((point, i) => {
    const at = `io.${i}`;
    if (!TAG.test(point.tag)) {
      add("save", `${at}.tag`, "Capital letters, digits and _, starting with a letter.");
    } else if (tags.has(point.tag)) {
      add("confirm", `${at}.tag`, `${point.tag} is used twice.`);
    }
    tags.set(point.tag, i);
    const address = iecAddress(point);
    const max = point.type === "BOOL" ? 63 : 31;
    if (!Number.isInteger(point.address) || point.address < 0 || point.address > max) {
      const area = point.direction === "input" ? "I" : "Q";
      const example = point.type === "BOOL" ? `%${area}X0.0 to %${area}X7.7` : `%${area}W0 to 31`;
      add("save", `${at}.address`, `Use ${example}.`);
    } else if (addresses.has(address)) {
      add("confirm", `${at}.address`, `${address} is already ${addresses.get(address)}.`);
    } else addresses.set(address, point.tag);
    add("save", `${at}.description`, textProblem(point.description, 200, "a description"));
  });
  if (!spec.io.length) add("save", "io", "Add at least one input and one output.");
  else {
    if (!spec.io.some((p) => p.role === "estop")) {
      add("confirm", "io", "Mark one input as the emergency stop.");
    }
    if (!spec.io.some((p) => p.direction === "output" && p.class !== "indicator")) {
      add("confirm", "io", "Add at least one output that drives something.");
    }
  }
  spec.interlocks.forEach((interlock, i) => {
    const [a, b] = interlock.outputs;
    const outputs = new Set(spec.io.filter((p) => p.direction === "output").map((p) => p.tag));
    if (a === b) add("save", `interlocks.${i}.outputs`, "Choose two different outputs.");
    else if (!outputs.has(a!) || !outputs.has(b!)) {
      add("confirm", `interlocks.${i}.outputs`, "Choose two outputs of this spec.");
    }
    add("save", `interlocks.${i}.reason`, textProblem(interlock.reason, 200, "the reason"));
  });
  const names = { steps: "a step", timers: "a timer", assumptions: "an assumption" } as const;
  for (const list of ["steps", "timers", "assumptions"] as const) {
    spec[list].forEach((text, i) =>
      add("save", `${list}.${i}`, textProblem(text, 400, names[list])),
    );
  }
  if (!spec.steps.length) add("save", "steps", "Add at least one step.");
  const ids = new Set<string>();
  spec.assertions.forEach((a, i) => {
    if (!/^A[0-9]{1,3}$/.test(a.id)) add("save", `assertions.${i}.id`, "Use A1 to A999.");
    else if (ids.has(a.id)) add("confirm", `assertions.${i}.id`, `${a.id} is used twice.`);
    ids.add(a.id);
    add("save", `assertions.${i}.text`, textProblem(a.text, 200, "the rule"));
    add("save", `assertions.${i}.expression`, textProblem(a.expression, 400, "the check"));
  });
  if (!spec.assertions.length) add("save", "assertions", "Add at least one check.");
  return problems;
}

const PLACES = ["assertions", "interlocks", "scenarios", "io"] as const;

/**
 * Problems out of an API refusal: by its `location`, else by the places the bench names in its
 * message (`assertions/A1: unknown signal 'PUMP'`). Whatever cannot be placed is kept whole.
 */
export function refusalProblems(
  spec: IoSpec,
  message: string,
  details: Record<string, unknown>[] | null,
): SpecProblem[] {
  const located = (details ?? []).flatMap((detail): SpecProblem[] => {
    const location = Array.isArray(detail.location) ? detail.location.map(String) : [];
    const at = location.indexOf("draft");
    if (at < 0) return [];
    const path = location.slice(at + 1).join(".");
    return [{ path, message: String(detail.message ?? message), blocks: "confirm" }];
  });
  if (located.length) return located;
  const named = message
    .replace(/^spec-bench: |^[^:;/]*: (?=[a-z]+\/)/, "")
    .split("; ")
    .flatMap((part): SpecProblem[] => {
      const match = /^(\w+)\/([^/:]+)([^:]*): ([\s\S]+)$/.exec(part);
      const section = PLACES.find((p) => p === match?.[1]);
      if (!match || !section) return [];
      const index =
        section === "assertions" || section === "scenarios"
          ? spec[section].findIndex((row) => row.id === match[2])
          : section === "io"
            ? spec.io.findIndex((row) => row.tag === match[2])
            : Number(match[2]);
      if (!(index >= 0)) return [];
      const field = {
        assertions: ".expression",
        io: ".tag",
        interlocks: ".outputs",
        scenarios: "",
      };
      return [
        { path: `${section}.${index}${field[section]}`, message: match[4]!, blocks: "confirm" },
      ];
    });
  return named.length ? named : [{ path: "", message, blocks: "confirm" }];
}

/** Rename a tag everywhere the spec uses it: interlocks, checks and scripted scenarios. */
export function renameTag(spec: IoSpec, index: number, to: string): IoSpec {
  const from = spec.io[index]?.tag;
  const io = spec.io.map((p, i) => (i === index ? { ...p, tag: to } : p));
  // Another row still has the name (or the row had none): its references are not this row's.
  if (!from || !TAG.test(from) || spec.io.some((p, i) => i !== index && p.tag === from)) {
    return { ...spec, io };
  }
  const word = new RegExp(`(?<![A-Za-z0-9_])${from}(?![A-Za-z0-9_])`, "g");
  const swap = (tag: string) => (tag === from ? to : tag);
  return {
    ...spec,
    io,
    interlocks: spec.interlocks.map((i) => ({ ...i, outputs: i.outputs.map(swap) })),
    assertions: spec.assertions.map((a) => ({
      ...a,
      expression: a.expression.replace(word, () => to),
    })),
    scenarios: spec.scenarios.map((s) => ({
      ...s,
      ...(s.actions
        ? {
            actions: s.actions.map((action) =>
              "press" in action
                ? { ...action, press: swap(action.press) }
                : { ...action, set: swap(action.set) },
            ),
          }
        : {}),
    })),
  };
}

/** A new row at the first free address, with a free tag. */
export function newPoint(
  spec: IoSpec,
  direction: SpecPoint["direction"],
  type: SpecPoint["type"] = "BOOL",
): SpecPoint {
  const used = new Set(
    spec.io.filter((p) => p.direction === direction && p.type === type).map((p) => p.address),
  );
  let address = 0;
  while (used.has(address)) address += 1;
  const tags = new Set(spec.io.map((p) => p.tag));
  const stem = direction === "input" ? "INPUT" : "OUTPUT";
  let n = 1;
  while (tags.has(`${stem}_${n}`)) n += 1;
  return { tag: `${stem}_${n}`, type, direction, address, description: "" };
}

export function nextAssertionId(spec: IoSpec): string {
  const ids = new Set(spec.assertions.map((a) => a.id));
  let n = 1;
  while (ids.has(`A${n}`)) n += 1;
  return `A${n}`;
}

/** Equal as JSON, whatever the order of keys. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => key in right && sameJson(left[key], right[key]))
  );
}

/** Versions come oldest first; the number is the place in that order. */
export function versionNumber(versions: readonly SpecVersion[], id: string | null): number | null {
  const at = versions.findIndex((v) => v.id === id);
  return at < 0 ? null : at + 1;
}

/** The draft is the latest confirmed version: there is nothing to confirm. */
export function isConfirmed(
  draft: IoSpec | null,
  plantId: string | null,
  versions: readonly SpecVersion[],
): boolean {
  const latest = versions.at(-1);
  return !!latest && !!draft && latest.plant_id === plantId && sameJson(latest.spec, draft);
}

export function specCounts(spec: IoSpec) {
  return {
    inputs: spec.io.filter((p) => p.direction === "input").length,
    outputs: spec.io.filter((p) => p.direction === "output").length,
    steps: spec.steps.length,
    timers: spec.timers.length,
    interlocks: spec.interlocks.length,
    assumptions: spec.assumptions.length,
    questions: spec.open_questions.length,
    checks: spec.assertions.length,
    scenarios: spec.scenarios.length,
  };
}

/** "1 input", "3 inputs". */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
