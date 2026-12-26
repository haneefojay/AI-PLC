import type { PlantComponent } from "@aiplc/ts-contracts";
import {
  ArrowRightIcon,
  CableIcon,
  CircleDotIcon,
  CylinderIcon,
  GaugeIcon,
  HeaterIcon,
  WavesIcon,
} from "lucide-react";

import { iecAddress } from "@/components/agent/spec-model";
import { formatValue } from "@/components/trace/trace-math";
import { cn } from "@/lib/utils";

import { faultForItem, faultWords, type PlantModel, type SampleReader } from "./plant-model";

function Belt({ className }: { className: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 32 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden
    >
      <rect x="1" y="10" width="30" height="10" rx="5" />
      <circle cx="6" cy="15" r="2" />
      <circle cx="26" cy="15" r="2" />
      <path d="M9 9V2h9v7M23 2h6m-3 0v6" />
    </svg>
  );
}

function Valve({ className }: { className: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 32 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden
    >
      <path d="M2 6v16L30 6v16ZM16 14V2m-6 0h12" />
    </svg>
  );
}

const symbols = {
  conveyor: Belt,
  motor: CircleDotIcon,
  heater: HeaterIcon,
  counter_sensor: GaugeIcon,
  tank: CylinderIcon,
  settling_tank: CylinderIcon,
  valve: Valve,
  pump: CircleDotIcon,
  air_pump: CircleDotIcon,
  level_switch: WavesIcon,
  level_sensor: GaugeIcon,
  turbidity_sensor: GaugeIcon,
};

/** The three reference parameters are connections, never editable settings. */
function links(part: PlantComponent) {
  return Object.entries(part.params).filter(
    ([key, target]) => target && ["tank", "into", "from"].includes(key),
  );
}

/** One signal path per component. The direction of flow between tanks is never guessed. */
export function ComposedView({
  plant,
  read,
  active = [],
}: {
  plant: PlantModel;
  read?: SampleReader;
  active?: readonly string[];
}) {
  function port(tag: string) {
    const point = plant.io.get(tag);
    const value = read?.(tag);
    return (
      <span className="min-w-0 font-mono text-code-md break-all">
        {tag}
        {point && <span className="block text-code-sm text-fg-muted">{iecAddress(point)}</span>}
        {read && (
          <span className={cn("block", value === true && "font-semibold text-energised-text")}>
            {value == null
              ? "No sample"
              : formatValue(
                  { name: tag, type: point?.type ?? "BOOL", unit: point?.unit ?? null },
                  value,
                  plant,
                )}
          </span>
        )}
      </span>
    );
  }
  return (
    <div data-slot="plant-view" className="max-h-full overflow-auto">
      <ul
        aria-label="Plant connections"
        className="divide-y divide-border rounded-sm border border-border"
      >
        {plant.spec.components.map((part) => {
          const bind = "bind" in part ? part.bind : null;
          const command = bind && "command" in bind && bind.command;
          const feedback =
            bind && ("feedback" in bind ? bind.feedback : "output" in bind ? bind.output : null);
          const Icon = symbols[part.type];
          const fault = faultForItem(part.id, plant, active);
          return (
            <li
              key={part.id}
              className={cn(
                "p-2",
                fault && "outline-1 -outline-offset-1 outline-dashed outline-warning-border",
              )}
            >
              <div className="grid grid-cols-[1fr_auto_1.2fr_auto_1fr] items-center gap-1 text-center text-body-sm">
                {command ? (
                  <>
                    <span>
                      <span className="sr-only">Command </span>
                      {port(command)}
                    </span>
                    <ArrowRightIcon aria-hidden className="size-3.5" />
                  </>
                ) : (
                  <>
                    <span />
                    <span />
                  </>
                )}
                <span className="min-w-0 rounded-sm border border-border-strong bg-sunken px-1 py-1.5 break-words">
                  <Icon aria-hidden className="mx-auto mb-1 h-5 w-8" />
                  <strong className="block font-mono break-all">{part.id}</strong>
                  {part.type.replaceAll("_", " ")}
                  {part.name && <span className="block text-fg-muted">{part.name}</span>}
                </span>
                {typeof feedback === "string" && (
                  <>
                    <ArrowRightIcon aria-hidden className="size-3.5" />
                    <span>
                      <span className="sr-only">Sensor </span>
                      {port(feedback)}
                    </span>
                  </>
                )}
              </div>
              {links(part).map(([key, target]) => (
                <p key={key} className="mt-1 flex items-center justify-center gap-1 text-body-sm">
                  <CableIcon aria-hidden className="size-3.5" />
                  {key} <code>{target}</code>
                </p>
              ))}
              {fault && (
                <p className="mt-1 text-label-sm text-warning-text">
                  FAULT INJECTED · {faultWords(fault, plant)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
