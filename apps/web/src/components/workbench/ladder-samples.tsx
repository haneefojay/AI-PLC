"use client";

import type { ProgramLadder } from "@aiplc/ts-contracts";
import { useMemo, useState } from "react";

// The reference models as the API serves them (packages/ladder/tests/regen_web_fixtures.py), and the
// shared power-flow vectors: values the interpreter of ladder-model.md §2 computed.
import everyElement from "../../../e2e/fixtures/ladder/every-element.json";
import mixer from "../../../e2e/fixtures/ladder/batch-mixer.json";
import vectors from "../../../../../schemas/examples/ladder-vectors/power-flow.json";
import { LadderDiagram } from "@/components/ladder/ladder-diagram";
import type { LadderSelection } from "@/components/ladder/ladder-model";
import type { ReadValue } from "@/components/ladder/ladder-power";

const EVERY = everyElement as unknown as ProgramLadder;
const MIXER = mixer as unknown as ProgramLadder;
const SCAN = vectors.cases[0].scans[7].values as Record<string, boolean | number>;
const MIXER_IO = new Set(MIXER.ladder!.io.map((point) => point.tag));

/** Every element without power flow, a batch mixer with it, and the same with only its I/O recorded. */
export function LadderSamples() {
  const [selection, setSelection] = useState<LadderSelection | null>(null);
  const [zoom, setZoom] = useState(1);
  const all = useMemo<ReadValue>(() => (name) => SCAN[name] ?? null, []);
  const ioOnly = useMemo<ReadValue>(
    () => (name) => (MIXER_IO.has(name) ? (SCAN[name] ?? null) : null),
    [],
  );
  const samples: [string, ProgramLadder, ReadValue | null][] = [
    ["Every element, no run", EVERY, null],
    ["Batch mixer, mixing, all values recorded", MIXER, all],
    ["Batch mixer, only its I/O recorded", MIXER, ioOnly],
  ];
  return (
    <div className="space-y-4">
      {samples.map(([title, program, read]) => (
        <figure key={title} className="space-y-1">
          <figcaption className="text-body-sm text-fg-muted">{title}</figcaption>
          <LadderDiagram
            model={program.ladder!}
            label={title}
            read={read}
            selection={selection}
            onSelect={setSelection}
            zoom={zoom}
            onZoom={setZoom}
            className="h-[480px] rounded border border-border"
          />
        </figure>
      ))}
    </div>
  );
}
