import { cn } from "@/lib/utils";

import { LABEL_SIZE, type ElementBox, type Turn, type Wire } from "./ladder-layout";
import { comparedText, timeLiteral, type NamedTimes } from "./ladder-model";
import type { ElementPower, Power, ReadValue, RungPower } from "./ladder-power";
import { valueText } from "./ladder-words";

/** `null`: no power flow is shown, so nothing says on, off or not recorded. */
export type Shown = Power | null;

/**
 * The line of a state (MASTER.md §8): on is energised and thicker, off is muted, and not recorded is
 * dashed so that it never looks like off.
 */
export function lineProps(state: Shown): {
  className: string;
  strokeWidth: number;
  strokeDasharray?: string;
} {
  if (state === "on") return { className: "stroke-energised", strokeWidth: 3 };
  if (state === "off") return { className: "stroke-fg-muted", strokeWidth: 1.5 };
  if (state === "unknown") {
    return { className: "stroke-fg-muted", strokeWidth: 1.5, strokeDasharray: "3 3" };
  }
  return { className: "stroke-fg", strokeWidth: 1.5 };
}

const LABEL = { fontSize: LABEL_SIZE, textAnchor: "middle" as const };

function sourcePower(power: RungPower | null, wire: Wire["source"]): Shown {
  if (!power) return null;
  if (wire.side === "conditions") return power.conditions;
  if (wire.side === "outputs") return power.outputs;
  const { side } = wire;
  const states = wire.paths.map((path) => power.elements.get(path)?.[side] ?? "unknown");
  if (states.includes("on")) return "on";
  return states.includes("unknown") ? "unknown" : "off";
}

export function WirePath({ wire, power }: { wire: Wire; power: RungPower | null }) {
  const state = sourcePower(power, wire.source);
  return (
    <path
      d={wire.d}
      fill="none"
      strokeLinecap={state === "unknown" ? "butt" : "square"}
      data-power={state ?? undefined}
      {...lineProps(state)}
    />
  );
}

/** The numbered arrow where a rung leaves one line and goes on in the next. */
export function TurnMark({ turn, power }: { turn: Turn; power: RungPower | null }) {
  const line = lineProps(sourcePower(power, turn.source));
  const out = turn.kind === "out";
  return (
    <g data-slot="ladder-turn">
      <path
        d={`M${turn.x} ${turn.y - 5}L${turn.x + 6} ${turn.y}L${turn.x} ${turn.y + 5}`}
        fill="none"
        {...line}
        strokeDasharray={undefined}
      />
      <text
        x={out ? turn.x + 2 : turn.x + 8}
        y={turn.y - 9}
        fontSize={LABEL_SIZE}
        textAnchor={out ? "middle" : "start"}
        className="fill-fg-muted font-mono"
      >
        {turn.number}
      </text>
    </g>
  );
}

interface SymbolProps {
  box: ElementBox;
  power: ElementPower | undefined;
  times: NamedTimes;
  read: ReadValue | null;
  edited: boolean;
}

/** Where the line with the address (or "edited") goes, below the element's wire. */
export const NOTE_BELOW: Record<string, number> = { compare: 58, move: 56 };
export const NOTE_BELOW_DEFAULT = 25;

/** One element of a rung: its symbol, its name above and its recorded number below. */
export function ElementSymbol(props: SymbolProps) {
  const { item } = props.box.element;
  switch (item.type) {
    case "no":
    case "nc":
      return <ContactSymbol {...props} tag={item.tag} closed={item.type === "nc"} />;
    case "compare":
      return <CompareSymbol {...props} item={item} />;
    case "coil":
    case "set":
    case "reset":
      return <CoilSymbol {...props} tag={item.tag} type={item.type} />;
    case "move":
      return <MoveSymbol {...props} item={item} />;
    default:
      return <BlockSymbol {...props} block={item} />;
  }
}

function Leads({ box, power, half }: { box: ElementBox; power?: ElementPower; half: number }) {
  const cx = box.x + box.width / 2;
  return (
    <>
      <path d={`M${box.x} ${box.wire}H${cx - half}`} {...lineProps(power?.in ?? null)} />
      <path
        d={`M${cx + half} ${box.wire}H${box.x + box.width}`}
        {...lineProps(power?.out ?? null)}
      />
    </>
  );
}

function Name({ box, children }: { box: ElementBox; children: string }) {
  return (
    <text x={box.x + box.width / 2} y={box.wire - 18} {...LABEL} className="fill-fg font-mono">
      {children}
    </text>
  );
}

function Value({ box, y, children }: { box: ElementBox; y: number; children: string | null }) {
  if (!children) return null;
  return (
    <text
      x={box.x + box.width / 2}
      y={y}
      {...LABEL}
      data-slot="ladder-value"
      className="fill-fg-muted font-mono"
    >
      {children}
    </text>
  );
}

function ContactSymbol({
  box,
  power,
  tag,
  closed,
}: SymbolProps & { tag: string; closed: boolean }) {
  const cx = box.x + box.width / 2;
  const y = box.wire;
  const pass = power?.pass ?? null;
  return (
    <>
      <Name box={box}>{tag}</Name>
      <Leads box={box} power={power} half={6} />
      {pass === "on" ? (
        <rect x={cx - 6} y={y - 11} width={12} height={22} className="fill-energised-surface" />
      ) : null}
      <path
        d={`M${cx - 6} ${y - 11}V${y + 11}M${cx + 6} ${y - 11}V${y + 11}`}
        {...lineProps(pass)}
      />
      {closed ? (
        <path
          d={`M${cx - 9} ${y + 11}L${cx + 9} ${y - 11}`}
          {...lineProps(pass)}
          strokeWidth={pass === "on" ? 2 : 1.5}
        />
      ) : null}
    </>
  );
}

function CoilSymbol({
  box,
  power,
  tag,
  type,
}: SymbolProps & { tag: string; type: "coil" | "set" | "reset" }) {
  const cx = box.x + box.width / 2;
  const y = box.wire;
  // The coil is its tag's own recorded value; the wires are the power.
  const state = power?.pass ?? null;
  return (
    <>
      <Name box={box}>{tag}</Name>
      <Leads box={box} power={power} half={11} />
      {state === "on" ? <circle cx={cx} cy={y} r={10} className="fill-energised-surface" /> : null}
      <path
        d={`M${cx - 6} ${y - 11}Q${cx - 16} ${y} ${cx - 6} ${y + 11}M${cx + 6} ${y - 11}Q${cx + 16} ${y} ${cx + 6} ${y + 11}`}
        fill="none"
        {...lineProps(state)}
      />
      {type === "coil" ? null : (
        <text x={cx} y={y + 4} {...LABEL} fontWeight={700} className="fill-fg font-mono">
          {type === "set" ? "S" : "R"}
        </text>
      )}
    </>
  );
}

/** A function-block box: its wire enters at the first row. */
function BoxFrame({
  box,
  top,
  height,
  state,
}: {
  box: ElementBox;
  top: number;
  height: number;
  state: Shown;
}) {
  return (
    <rect
      x={box.x + 9}
      y={top}
      width={box.width - 18}
      height={height}
      rx={2}
      {...lineProps(state)}
      className={cn(
        state === "on" ? "fill-energised-surface" : "fill-panel",
        lineProps(state).className,
      )}
    />
  );
}

function CompareSymbol({
  box,
  power,
  read,
  times,
  item,
}: SymbolProps & { item: Extract<ElementBox["element"]["item"], { type: "compare" }> }) {
  const cx = box.x + box.width / 2;
  const y = box.wire;
  const value = (ref: string) => {
    const recorded = read?.(ref) ?? null;
    return recorded === null ? "?" : valueText(ref, recorded);
  };
  const named = typeof item.right === "string" ? times.get(item.right) : undefined;
  const right =
    named !== undefined
      ? timeLiteral(named)
      : typeof item.right === "string"
        ? value(item.right)
        : comparedText(item.left, item.right, times);
  const unknown = power?.pass === "unknown";
  return (
    <>
      <Leads box={box} power={power} half={box.width / 2 - 9} />
      <BoxFrame box={box} top={y - 12} height={46} state={power?.pass ?? null} />
      <text x={cx} y={y + 3} {...LABEL} fontWeight={700} className="fill-fg font-mono">
        {item.op}
      </text>
      <text x={cx} y={y + 16} {...LABEL} className="fill-fg font-mono">
        {item.left}
      </text>
      <text x={cx} y={y + 29} {...LABEL} className="fill-fg font-mono">
        {comparedText(item.left, item.right, times)}
      </text>
      <Value box={box} y={y + 46}>
        {read ? (unknown ? "not recorded" : `${value(item.left)} ${item.op} ${right}`) : null}
      </Value>
    </>
  );
}

function MoveSymbol({
  box,
  power,
  read,
  item,
}: SymbolProps & { item: Extract<ElementBox["element"]["item"], { type: "move" }> }) {
  const left = box.x + 15;
  const y = box.wire;
  return (
    <>
      <Leads box={box} power={power} half={box.width / 2 - 9} />
      <BoxFrame box={box} top={y - 14} height={46} state={power?.in ?? null} />
      <text
        x={box.x + box.width / 2}
        y={y - 1}
        {...LABEL}
        fontWeight={700}
        className="fill-fg font-mono"
      >
        MOVE
      </text>
      <text x={left} y={y + 13} fontSize={LABEL_SIZE} className="fill-fg font-mono">
        <tspan className="fill-fg-muted">IN </tspan>
        {item.value}
      </text>
      <text x={left} y={y + 26} fontSize={LABEL_SIZE} className="fill-fg font-mono">
        <tspan className="fill-fg-muted">OUT </tspan>
        {item.tag}
      </text>
      <Value box={box} y={y + 44}>
        {read ? valueText(item.tag, read(item.tag)) : null}
      </Value>
    </>
  );
}

function BlockSymbol({
  box,
  power,
  read,
  edited,
  block,
}: SymbolProps & { block: Extract<ElementBox["element"], { kind: "block" }>["item"] }) {
  const { x, width, wire } = box;
  const top = wire - 24;
  const state = power?.pass ?? null;
  const pins = box.pins ?? [];
  const bottom = pins[pins.length - 1].y + 11;
  return (
    <>
      <text x={x + width / 2} y={wire - 29} {...LABEL} className="fill-fg font-mono">
        {block.name}{" "}
      </text>
      <rect
        x={x}
        y={top}
        width={width}
        height={bottom - top}
        rx={2}
        {...lineProps(state)}
        className={cn(
          state === "on" ? "fill-energised-surface" : "fill-panel",
          lineProps(state).className,
        )}
      />
      <text
        x={x + width / 2}
        y={wire - 10}
        {...LABEL}
        fontWeight={700}
        className="fill-fg font-mono"
      >
        {block.type.toUpperCase()}
        {edited ? <tspan fontWeight={400}> · edited</tspan> : null}{" "}
      </text>
      {pins.map((pin) => {
        const [name, ...rest] = (pin.left ?? "").split(" ");
        const member = pin.value ? `${block.name}.${pin.value}` : null;
        return (
          <g key={pin.y}>
            <text x={x + 6} y={pin.y + 4} fontSize={LABEL_SIZE} className="fill-fg font-mono">
              <tspan className="fill-fg-muted">{pin.value ?? name}</tspan>
              {rest.length ? ` ${rest.join(" ")}` : null}
              {member && read ? (
                <tspan data-slot="ladder-value">{` ${read(member) === null ? "?" : valueText(member, read(member))}`}</tspan>
              ) : null}{" "}
            </text>
            {pin.right ? (
              <text
                x={x + width - 6}
                y={pin.y + 4}
                fontSize={LABEL_SIZE}
                textAnchor="end"
                className="fill-fg-muted font-mono"
              >
                {pin.right}{" "}
              </text>
            ) : null}
          </g>
        );
      })}
    </>
  );
}
