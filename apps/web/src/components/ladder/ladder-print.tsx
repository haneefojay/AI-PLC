"use client";

import "./ladder.css";

import type { LadderModel } from "@aiplc/ts-contracts";
import { useMemo, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { naturalWidth } from "./ladder-layout";
import { ioLocations, namedTimes } from "./ladder-model";
import { RungView } from "./ladder-rung";

/** The printable width of A4 landscape inside 12 mm margins, in CSS pixels, less the rails. */
const PAGE_WIDTH = Math.floor(((297 - 24) / 25.4) * 96) - 8;
const MIN_PRINT_ZOOM = 0.7;

export interface LadderPrintProps {
  model: LadderModel;
  /** "Motor start/stop" */
  project: string;
  /** "v4", and the program's hash when it is saved. */
  version: string;
  hash: string | null;
  /** The verification status in words, for example "Passed" or "Not verified". */
  status: string;
  /** "Scripted model", when an AI did not write it; null when there is nothing to say. */
  scripted: string | null;
}

/**
 * The ladder as printed: A4 landscape, light colours, every address, the draft label and the
 * verification status, and no rung split across pages. It is in the page only while printing.
 */
export function LadderPrint(props: LadderPrintProps) {
  const printing = usePrinting();
  if (!printing) return null;
  return createPortal(<LadderSheet {...props} />, document.body);
}

const nothing = () => {};

export function LadderSheet({ model, project, version, hash, status, scripted }: LadderPrintProps) {
  const locations = useMemo(() => ioLocations(model), [model]);
  const times = useMemo(() => namedTimes(model), [model]);
  // Smaller only as far as it stays readable; longer rungs wrap.
  const widest = Math.max(...model.rungs.map((rung) => naturalWidth(rung, times)));
  const zoom = Math.max(MIN_PRINT_ZOOM, Math.min(1, PAGE_WIDTH / widest));
  return (
    <div className="ladder-print light">
      <header className="mb-4 border-b border-border-strong pb-2">
        <h1 className="text-headline-md">
          {project} · {model.name} · {version}
        </h1>
        <p className="text-body-sm">
          Draft — requires engineer review · {status}
          {scripted ? ` · ${scripted}` : null}
          {hash ? (
            <>
              {" · sha256 "}
              <span className="font-mono">{hash}</span>
            </>
          ) : null}
        </p>
      </header>
      <ol>
        {model.rungs.map((rung, i) => (
          <RungView
            key={rung.id}
            rung={rung}
            index={i}
            available={Math.floor(PAGE_WIDTH / zoom)}
            zoom={zoom}
            locations={locations}
            times={times}
            read={null}
            valuesKey=""
            selected={null}
            current={null}
            edited=""
            hasEdit={false}
            problems=""
            print
            onPick={nothing}
          />
        ))}
      </ol>
    </div>
  );
}

/** True while the browser lays the page out for paper. */
export function usePrinting(): boolean {
  return useSyncExternalStore(
    subscribePrinting,
    () => printing || Boolean(window.matchMedia?.("print").matches),
    () => false,
  );
}

let printing = false;

function subscribePrinting(onChange: () => void): () => void {
  const before = () => {
    printing = true;
    onChange();
  };
  const after = () => {
    printing = false;
    onChange();
  };
  const media = window.matchMedia?.("print");
  window.addEventListener("beforeprint", before);
  window.addEventListener("afterprint", after);
  media?.addEventListener?.("change", onChange);
  return () => {
    window.removeEventListener("beforeprint", before);
    window.removeEventListener("afterprint", after);
    media?.removeEventListener?.("change", onChange);
  };
}
