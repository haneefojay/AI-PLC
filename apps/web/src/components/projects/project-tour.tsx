"use client";

import { useRef, useState } from "react";
import { ArrowRight, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TOUR_KEY } from "@/components/session/client-state";

const steps = [
  [
    "Describe",
    "Create a project and describe the equipment, I/O and interlocks. For a tank, specify when the pump must stop. Check the proposed specification before confirming it.",
  ],
  [
    "Verify",
    "Run the program against the confirmed scenarios. Inspect failures in the trace, including what happens when a fault is injected. Agent messages and agent runs use your AI budget.",
  ],
  [
    "Report",
    "Open the run report to review the verification level, scenarios and failed checks. A pass covers only the tested conditions. Generated programs are drafts requiring engineer review.",
  ],
] as const;

function initialStep() {
  try {
    return localStorage.getItem(TOUR_KEY) ? -1 : 0;
  } catch {
    return 0;
  }
}

// Mounted after the session check. Only a browser preference survives sign-out.
export function ProjectTour() {
  const [step, setStep] = useState(initialStep);
  const title = useRef<HTMLHeadingElement>(null);
  const replay = useRef<HTMLButtonElement>(null);
  function move(next: number) {
    if (next < 0) {
      try {
        localStorage.setItem(TOUR_KEY, "done");
      } catch {
        /* Private browsing. */
      }
    }
    setStep(next);
    requestAnimationFrame(() => (next < 0 ? replay : title).current?.focus());
  }
  if (step < 0)
    return (
      <div className="bg-panel px-3 pb-2">
        <Button ref={replay} variant="ghost" size="sm" onClick={() => move(0)}>
          <BookOpen aria-hidden />
          Replay tour
        </Button>
      </div>
    );
  const [label, copy] = steps[step];
  return (
    <section
      aria-labelledby="tour-title"
      className="grid shrink-0 gap-2 border-t border-border bg-panel px-4 py-3"
    >
      <h2 id="tour-title" ref={title} tabIndex={-1} className="text-title-sm">
        Getting started · {step + 1} of 3 · {label}
      </h2>
      <p className="max-w-180">{copy}</p>
      <div className="flex items-center gap-2">
        {step > 0 && (
          <Button variant="outline" size="sm" onClick={() => move(step - 1)}>
            Back
          </Button>
        )}
        <Button size="sm" onClick={() => move(step === 2 ? -1 : step + 1)}>
          {step === 2 ? "Finish tour" : "Next"}
          <ArrowRight aria-hidden />
        </Button>
        {step < 2 && (
          <Button variant="ghost" size="sm" onClick={() => move(-1)}>
            Skip tour
          </Button>
        )}
      </div>
    </section>
  );
}
