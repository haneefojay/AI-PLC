import type { LadderBlock, LadderLogic, LadderOutput, LadderRung } from "@aiplc/ts-contracts";

import {
  comparedText,
  isTimer,
  NO_TIMES,
  secondPin,
  timeWords,
  type NamedTimes,
  type RungElement,
} from "./ladder-model";
import type { ElementPower, Power, ReadValue } from "./ladder-power";

/** The ladder in words: names for elements and a sentence for every rung (design spec §15.8). */

const BLOCK_NAMES: Record<LadderBlock["type"], string> = {
  ton: "on-delay timer",
  tof: "off-delay timer",
  tp: "pulse timer",
  ctu: "up counter",
  ctd: "down counter",
};

const COMPARED: Record<string, string> = {
  "=": "equals",
  "<>": "is not",
  "<": "is below",
  "<=": "is at most",
  ">": "is above",
  ">=": "is at least",
};

export const POWER_WORDS: Record<Power, string> = {
  on: "on",
  off: "off",
  unknown: "not recorded",
};

export function blockTypeName(type: LadderBlock["type"]): string {
  return BLOCK_NAMES[type];
}

/** "2 s" and "850 ms": a recorded elapsed time. */
export function elapsedText(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 2)} s`;
}

export function valueText(ref: string, value: boolean | number | null): string {
  if (value === null) return "not recorded";
  if (typeof value === "boolean") return value ? "on" : "off";
  return ref.endsWith(".ET") ? elapsedText(value) : String(value);
}

function conditionWords(logic: LadderLogic, times: NamedTimes, nested = false): string {
  switch (logic.type) {
    case "no":
      return `${logic.tag} is on`;
    case "nc":
      return `${logic.tag} is off`;
    case "compare":
      return `${logic.left} ${COMPARED[logic.op]} ${comparedText(logic.left, logic.right, times)}`;
    default: {
      if (logic.items.length === 1) return conditionWords(logic.items[0], times, nested);
      const words = logic.items
        .map((item) => conditionWords(item, times, true))
        .join(logic.type === "series" ? " and " : " or ");
      return nested ? `(${words})` : words;
    }
  }
}

function outputWords(output: LadderOutput): string {
  switch (output.type) {
    case "coil":
      return `${output.tag} is on`;
    case "set":
      return `${output.tag} is set on`;
    case "reset":
      return `${output.tag} is reset to off`;
    case "move":
      return `${output.tag} takes ${output.value}`;
  }
}

function list(parts: string[]): string {
  if (parts.length < 2) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** What a rung does, in one or two sentences. */
export function rungSentence(rung: LadderRung, times: NamedTimes = NO_TIMES): string {
  if (rung.kind === "st") return `ST block, runs on every scan: ${rung.st}`;
  const outputs = list((rung.outputs ?? []).map(outputWords));
  const conditions = rung.logic ? conditionWords(rung.logic, times) : null;
  if (!rung.block) {
    return conditions ? `When ${conditions}: ${outputs}.` : `On every scan: ${outputs}.`;
  }
  const { block } = rung;
  const second = secondPin(block);
  const runs = isTimer(block)
    ? `When ${conditions}: ${BLOCK_NAMES[block.type]} ${block.name} runs, preset ${timeWords(block.preset_ms, times)}.`
    : `When it becomes true that ${conditions}: ${BLOCK_NAMES[block.type]} ${block.name} counts once, preset ${block.preset}.`;
  const resets = second
    ? ` When ${conditionWords(second.logic, times)}: ${block.name} is ${second.pin === "R" ? "reset to 0" : "loaded with its preset"}.`
    : "";
  return `${runs}${resets}${outputs ? ` When ${block.name}.Q is on: ${outputs}.` : ""}`;
}

/** What an element is, with its address and, when there is power flow, its recorded state. */
export function elementName(
  element: RungElement,
  locations: ReadonlyMap<string, string>,
  state?: { read: ReadValue; power: ElementPower | undefined },
  times: NamedTimes = NO_TIMES,
): string {
  const parts: string[] = [];
  const at = (tag: string) => {
    const location = locations.get(tag);
    if (location) parts.push(location);
  };
  const { item } = element;
  switch (item.type) {
    case "no":
    case "nc":
      parts.push(
        item.tag,
        item.type === "no" ? "normally open contact" : "normally closed contact",
      );
      at(item.tag);
      if (state) parts.push(valueText(item.tag, state.read(item.tag)));
      break;
    case "compare": {
      parts.push(`${item.left} ${COMPARED[item.op]} ${comparedText(item.left, item.right, times)}`);
      parts.push("comparison");
      at(item.left);
      if (state) parts.push(`${item.left} ${valueText(item.left, state.read(item.left))}`);
      break;
    }
    case "coil":
    case "set":
    case "reset":
      parts.push(item.tag, item.type === "coil" ? "coil" : `${item.type} coil`);
      at(item.tag);
      if (state) parts.push(valueText(item.tag, state.read(item.tag)));
      break;
    case "move":
      parts.push(`Move ${item.value} to ${item.tag}`);
      at(item.tag);
      if (state) parts.push(`${item.tag} ${valueText(item.tag, state.read(item.tag))}`);
      break;
    default: {
      parts.push(item.name, BLOCK_NAMES[item.type]);
      parts.push(`preset ${isTimer(item) ? timeWords(item.preset_ms, times) : item.preset}`);
      if (state) {
        const second = isTimer(item) ? "ET" : "CV";
        const value = state.read(`${item.name}.${second}`);
        parts.push(`Q ${valueText(`${item.name}.Q`, state.read(`${item.name}.Q`))}`);
        parts.push(`${second} ${valueText(`${item.name}.${second}`, value)}`);
      }
    }
  }
  if (state?.power && element.kind === "logic") {
    const { pass } = state.power;
    if (pass !== "unknown") parts.push(pass === "on" ? "passes power" : "blocks power");
  }
  return parts.join(", ");
}
