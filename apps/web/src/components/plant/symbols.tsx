import type { DiagramItem, DiagramSymbol, PassiveItem, PlantSpec } from "@aiplc/ts-contracts";

import { cn } from "@/lib/utils";

import { faultWords, passiveLabel, type DeviceState, type PlantModel } from "./plant-model";

/** Each symbol's box in diagram units; items are placed by their top-left corner. */
export const SYMBOL_BOX: Record<DiagramSymbol | PassiveItem["symbol"], [number, number]> = {
  tank: [90, 150],
  settling_tank: [90, 150],
  valve: [36, 22],
  pump: [30, 30],
  air_pump: [30, 30],
  motor: [30, 30],
  level_switch: [70, 20],
  level_sensor: [26, 26],
  turbidity_sensor: [26, 26],
  pushbutton: [72, 20],
  selector: [72, 20],
  estop: [26, 26],
  lamp: [20, 20],
  filter_column: [24, 64],
};

/** Symbols whose label and state are written to their right (design spec §11.4). */
const SIDE_LABELLED = new Set<DiagramSymbol>([
  "level_switch",
  "level_sensor",
  "turbidity_sensor",
  "pushbutton",
  "selector",
  "estop",
  "lamp",
]);

/** Both tank types, as a symbol or a component type, are drawn, linked and labelled as a tank. */
export const isTank = (type: string | undefined) => type === "tank" || type === "settling_tank";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

/** `tag` is what a level switch's plate shows; the plate grows to hold a long one. */
export function itemBox(
  item: Pick<DiagramItem | PassiveItem, "symbol" | "x" | "y">,
  tag = "",
): Box {
  const [least, h] = SYMBOL_BOX[item.symbol];
  const w = item.symbol === "level_switch" ? Math.max(least, tag.length * MONO + 12) : least;
  return { x: item.x, y: item.y, w, h, cx: item.x + w / 2, cy: item.y + h / 2 };
}

const TEXT = 12;
const SMALL = 11.5;
/** Approximate advance of an 11.5 px character, to size frames and keep links clear of labels. */
const CHAR = 5.6;
/** Advance of a 12 px monospace character. */
const MONO = 7.7;
/**
 * Text inside a tank keeps clear of the surface line, which rests at the switches' set points. Wide
 * enough to cover a space, or the line shows there as a hyphen ("70-%").
 */
const HALO = {
  className: "stroke-panel",
  strokeWidth: 5,
  strokeLinejoin: "round",
  paintOrder: "stroke",
} as const;
/** Line spacing of fault text. */
const LINE = 11;

/** Where the side labels of an item end, so a link leaving to the right starts after them. */
export function labelRight(item: DiagramItem, state: DeviceState, box: Box): number {
  if (!SIDE_LABELLED.has(item.symbol)) return box.x + box.w;
  const lines = [state.label, state.words];
  if (item.symbol === "level_switch") lines.splice(0, 2, `${state.label} · ${state.words}`);
  return box.x + box.w + 6 + Math.max(...lines.map((l) => l.length)) * CHAR + 4;
}

const EQ = "fill-panel stroke-fg";
const ON = "fill-energised-surface stroke-energised";

/** The symbol itself: shape, fill and plate. State is also written out by `SymbolLabels`. */
export function SymbolShape({
  item,
  state,
  box,
  spec,
}: {
  item: DiagramItem;
  state: DeviceState;
  box: Box;
  spec: PlantSpec;
}) {
  const { x, y, w, h, cx, cy } = box;
  const tone = state.on ? ON : EQ;
  const strokeWidth = state.on ? 2 : 1.5;
  switch (item.symbol) {
    case "tank":
    case "settling_tank": {
      const fillH = ((h - 2) * Math.max(0, Math.min(100, state.levelPct ?? 0))) / 100;
      const switches = spec.components.filter(
        (c) => c.type === "level_switch" && c.params.tank === item.ref,
      );
      return (
        <g data-symbol={item.symbol}>
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            rx={3}
            className={cn("fill-panel", state.overflow ? "stroke-danger" : "stroke-fg")}
            strokeWidth={state.overflow ? 2.5 : 1.5}
          />
          <rect
            data-part="liquid"
            x={x + 1}
            y={y + h - 1 - fillH}
            width={w - 2}
            height={fillH}
            className="fill-sunken"
          />
          <path
            d={`M${x + 1} ${y + h - 1 - fillH} H${x + w - 1}`}
            className="stroke-fg-muted"
            strokeWidth={1}
          />
          {switches.map((c) => {
            if (c.type !== "level_switch") return null;
            const ty = y + h - (h * c.params.at_pct) / 100;
            return (
              <g key={c.id}>
                <path d={`M${x + w - 10} ${ty} H${x + w}`} className="stroke-fg-muted" />
                <text
                  x={x + w - 12}
                  y={ty + 3}
                  textAnchor="end"
                  fontSize={SMALL}
                  {...HALO}
                  className={cn(HALO.className, "fill-fg-muted")}
                >
                  {c.params.at_pct} %
                </text>
              </g>
            );
          })}
        </g>
      );
    }
    case "valve":
      return (
        <g data-symbol="valve">
          <path
            d={`M${x} ${y} L${x + w} ${y + h} V${y} L${x} ${y + h} Z`}
            className={tone}
            strokeWidth={strokeWidth}
          />
          <path
            d={`M${cx} ${cy} V${y - 8} M${cx - 7} ${y - 8} H${cx + 7}`}
            className={state.on ? "stroke-energised" : "stroke-fg"}
            strokeWidth={1.5}
            fill="none"
          />
        </g>
      );
    case "pump":
    case "motor":
      return (
        <g data-symbol={item.symbol}>
          <circle cx={cx} cy={cy} r={w / 2} className={tone} strokeWidth={strokeWidth} />
          {item.symbol === "pump" ? (
            <path
              d={`M${cx - 6} ${cy - 8} L${cx + 9} ${cy} L${cx - 6} ${cy + 8}`}
              fill="none"
              className={state.on ? "stroke-energised" : "stroke-fg"}
              strokeWidth={1.5}
            />
          ) : (
            <text
              x={cx}
              y={cy + 4}
              textAnchor="middle"
              fontSize={TEXT}
              className={state.on ? "fill-energised-text" : "fill-fg"}
            >
              M
            </text>
          )}
        </g>
      );
    case "air_pump":
      // Two converging lines, the usual compressor symbol, so it is never read as a liquid pump.
      return (
        <g data-symbol="air_pump">
          <circle cx={cx} cy={cy} r={w / 2} className={tone} strokeWidth={strokeWidth} />
          <path
            d={`M${cx - 10} ${cy - 11} L${cx + 14} ${cy - 5} M${cx - 10} ${cy + 11} L${cx + 14} ${cy + 5}`}
            fill="none"
            className={state.on ? "stroke-energised" : "stroke-fg"}
            strokeWidth={1.5}
          />
        </g>
      );
    case "level_switch":
      return (
        <g data-symbol="level_switch">
          <rect x={x} y={y} width={w} height={h} rx={3} className={EQ} strokeWidth={1.5} />
          <text x={x + 6} y={y + 14} fontSize={TEXT} className="fill-fg font-mono">
            {state.tag}
          </text>
        </g>
      );
    case "level_sensor":
    case "turbidity_sensor":
      return (
        <g data-symbol={item.symbol}>
          <circle cx={cx} cy={cy} r={w / 2} className={EQ} strokeWidth={1.5} />
          <text x={cx} y={cy + 4} textAnchor="middle" fontSize={TEXT} className="fill-fg">
            {item.symbol === "level_sensor" ? "LT" : "AT"}
          </text>
        </g>
      );
    case "pushbutton":
    case "selector":
      return (
        <g data-symbol={item.symbol}>
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            rx={item.symbol === "pushbutton" ? 10 : 3}
            className={cn(
              "stroke-fg",
              state.pressed || state.turned ? "fill-sunken" : "fill-panel",
            )}
            strokeWidth={state.pressed || state.turned ? 2.5 : 1.5}
          />
          <text
            x={cx}
            y={y + 14}
            textAnchor="middle"
            fontSize={SMALL}
            className="fill-fg font-mono"
          >
            {item.ref}
          </text>
        </g>
      );
    case "estop":
      return (
        <g data-symbol="estop">
          <circle
            cx={cx}
            cy={cy}
            r={w / 2}
            className={state.pressed ? "fill-danger-surface stroke-danger" : EQ}
            strokeWidth={state.pressed ? 2.5 : 1.5}
          />
          <circle
            cx={cx}
            cy={cy}
            r={w / 2 - 5}
            fill="none"
            className={state.pressed ? "stroke-danger" : "stroke-fg"}
            strokeWidth={1.5}
          />
        </g>
      );
    case "lamp":
      return (
        <g data-symbol="lamp">
          <circle cx={cx} cy={cy} r={w / 2} className={tone} strokeWidth={strokeWidth} />
          <path
            d={`M${cx - 6} ${cy - 6} L${cx + 6} ${cy + 6} M${cx + 6} ${cy - 6} L${cx - 6} ${cy + 6}`}
            className={state.on ? "stroke-energised" : "stroke-fg"}
            strokeWidth={1.5}
          />
        </g>
      );
  }
}

/** The item's name and its state in words (never colour alone). */
export function SymbolLabels({
  item,
  state,
  box,
  name,
}: {
  item: DiagramItem;
  state: DeviceState;
  box: Box;
  /** The component's name, shown beside a tank's id. */
  name?: string | null;
}) {
  const { x, y, w, h } = box;
  const alarm = state.overflow || (item.symbol === "estop" && state.pressed);
  const stateClass = alarm
    ? "fill-danger-text font-semibold"
    : state.on
      ? "fill-energised-text font-semibold"
      : "fill-fg-muted";

  if (isTank(item.symbol)) {
    const [level, litres, turbidity] = state.words.split(" · ");
    return (
      <g data-part="labels">
        {/* Right of where a pipe enters from above (x + 14), so the label never sits on it. */}
        <text x={x + 24} y={y - 6} fontSize={TEXT} className="fill-fg">
          <tspan className="font-mono">{item.ref}</tspan>
          {name ? (
            <tspan fontSize={SMALL} className="fill-fg-muted" dx={4}>
              {name}
            </tspan>
          ) : null}
        </text>
        <text
          x={x + 6}
          y={y + 15}
          fontSize={TEXT}
          {...HALO}
          className={cn(
            HALO.className,
            "font-semibold",
            state.overflow ? "fill-danger-text" : "fill-fg",
          )}
        >
          {level}
        </text>
        <text
          x={x + 6}
          y={y + 27}
          fontSize={SMALL}
          {...HALO}
          // A full tank has no surface line there, and "overflow" sits close to the set points.
          strokeWidth={state.overflow ? 0 : HALO.strokeWidth}
          className={cn(HALO.className, stateClass)}
        >
          {litres}
        </text>
        {turbidity ? (
          <text
            x={x + 6}
            y={y + h / 2 + 4}
            fontSize={SMALL}
            {...HALO}
            className={cn(HALO.className, "fill-fg")}
          >
            {turbidity}
          </text>
        ) : null}
      </g>
    );
  }
  if (item.symbol === "level_switch") {
    return (
      <text data-part="labels" x={x + w + 6} y={y + 14} fontSize={SMALL} className="fill-fg-muted">
        {state.label} · <tspan className="fill-fg">{state.words}</tspan>
      </text>
    );
  }
  if (SIDE_LABELLED.has(item.symbol)) {
    const top = y + 9;
    return (
      <g data-part="labels">
        <text x={x + w + 6} y={top} fontSize={TEXT} className="fill-fg">
          {state.label}
        </text>
        <text x={x + w + 6} y={top + 12} fontSize={SMALL} className={stateClass}>
          {state.words}
        </text>
      </g>
    );
  }
  // Valve, pumps, motor: label and state below the symbol, clear of a fault frame's edge.
  return (
    <g data-part="labels">
      <text x={x} y={y + h + 16} fontSize={TEXT} className="fill-fg">
        {state.label}
      </text>
      <text x={x} y={y + h + 28} fontSize={SMALL} className={stateClass}>
        {state.words}
      </text>
    </g>
  );
}

/**
 * A dashed `warning` frame around a faulted symbol (and a switch's or sensor's label), with
 * "FAULT INJECTED", what the fault does and, when the trace names it, what it should read. The
 * text sits below the labels so it never runs across another device's text.
 */
export function FaultFrame({
  item,
  state,
  box,
  labelEnd,
  plant,
}: {
  item: DiagramItem;
  state: DeviceState;
  box: Box;
  labelEnd: number;
  plant: Pick<PlantModel, "io">;
}) {
  if (!state.fault) return null;
  const { x, y, w, h } = box;
  const around = ["level_switch", "level_sensor", "turbidity_sensor"].includes(item.symbol);
  const pad = ["estop", "pushbutton", "selector"].includes(item.symbol) ? 3 : 5;
  const lines = ["FAULT INJECTED", faultWords(state.fault, plant)];
  if (state.shouldRead) lines.push(`should read ${state.shouldRead}`);
  const side = SIDE_LABELLED.has(item.symbol);
  const textX = side ? x + w + 6 : x;
  const textY = item.symbol === "level_switch" ? y + 28 : side ? y + 34 : y + h + 42;
  // A switch's or sensor's frame also holds its fault text; other frames hold the symbol only.
  const right = around
    ? Math.max(labelEnd, textX + Math.max(...lines.map((l) => l.length)) * CHAR)
    : x + w;
  const bottom = around ? textY + LINE * (lines.length - 1) + 1 : y + h;
  return (
    <g data-part="fault" data-fault={state.fault.id}>
      <rect
        x={x - pad}
        y={y - pad}
        width={right - x + 2 * pad}
        height={bottom - y + 2 * pad}
        rx={3}
        fill="none"
        className="stroke-warning"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      {lines.map((line, i) => (
        <text
          key={line}
          x={textX}
          y={textY + i * LINE}
          fontSize={SMALL}
          className={cn("fill-warning-text", i === 0 ? "font-bold" : "font-normal")}
        >
          {line}
        </text>
      ))}
    </g>
  );
}

/** Characters per line of a passive item's label, which stands above it in the pipe run. */
const PASSIVE_LINE = 14;

/** Splits a label into lines of at most `PASSIVE_LINE` characters, at spaces. */
function wrap(label: string): string[] {
  const lines: string[] = [];
  for (const word of label.split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= PASSIVE_LINE) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else lines.push(word);
  }
  return lines;
}

/**
 * Equipment that is drawn and not simulated (plant-format.md §8). One muted look and no state: it
 * takes no `DeviceState`, so it cannot look energised, running or faulty.
 */
export function PassiveSymbol({ item, box }: { item: PassiveItem; box: Box }) {
  const { x, y, w, h, cx } = box;
  const bed = y + h * 0.34;
  const split = y + h * 0.58;
  const floor = y + h * 0.84;
  const lines = wrap(passiveLabel(item));
  return (
    <g data-symbol={item.symbol} data-passive="true">
      <rect x={x} y={y} width={w} height={h} rx={8} className="fill-panel stroke-fg-muted" />
      {/* Two layers of filter media on a support plate. */}
      <path
        d={`M${x} ${bed} H${x + w} M${x} ${split} H${x + w} M${x} ${floor} H${x + w}`}
        className="stroke-fg-muted"
      />
      <path
        d={[0.25, 0.5, 0.75].map((f) => `M${x + w * f} ${split + 3} V${floor - 3}`).join(" ")}
        className="stroke-fg-muted"
        strokeDasharray="1.5 3"
      />
      <text data-part="labels" fontSize={SMALL} textAnchor="middle" className="fill-fg-muted">
        {lines.map((line, i) => (
          <tspan key={i} x={cx} y={y - 7 - (lines.length - 1 - i) * 12}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}
