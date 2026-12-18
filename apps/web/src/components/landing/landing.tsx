"use client";

import Link from "next/link";

import { useSignedInRedirect } from "@/components/auth/use-signed-in-redirect";

const STEPS = [
  {
    stage: "Describe and confirm the spec",
    text: "Describe the process in plain English. Review the I/O list, timers, interlocks and checks the program will be held to, and confirm it.",
  },
  {
    stage: "Generate and verify",
    text: "IEC 61131-3 Structured Text is compiled with a real compiler and run against a simulated plant, with faults injected, until every check passes or the round limit is reached.",
  },
  {
    stage: "Review, approve and deploy",
    text: "An engineer reviews the program and its evidence, approves that exact version, and deploys it to the controller from the rig.",
  },
] as const;

/**
 * `/` for visitors (design spec §12.2): what Zoralogic does, plainly; signed-in users go on to
 * their projects. Not a marketing page (ai-plc-ui §9).
 */
export function Landing() {
  useSignedInRedirect("/projects");
  return (
    <div className="mx-auto flex w-full max-w-180 flex-col gap-6 px-6 pb-12">
      <div className="flex flex-col gap-2">
        <h1 className="text-headline-lg">
          PLC logic, verified against a simulated plant before it runs.
        </h1>
        <p className="text-body-md text-fg-muted">
          Zoralogic writes control logic from a description of your process and proves it against a
          plant model with injected faults, the way you would test it at the bench. Nothing reaches
          a controller until an engineer has reviewed the evidence and approved it.
        </p>
      </div>
      <section aria-labelledby="how-title" className="rounded border border-border bg-panel">
        <h2 id="how-title" className="border-b border-border px-4 py-2 text-title-sm">
          How a program gets to the rig
        </h2>
        <ol className="divide-y divide-border">
          {STEPS.map((step, index) => (
            <li key={step.stage} className="grid grid-cols-[2rem_14rem_1fr] gap-3 px-4 py-3">
              <span className="font-mono text-code-md text-fg-muted">{index + 1}</span>
              <span className="text-title-sm">{step.stage}</span>
              <span className="text-body-md text-fg-muted">{step.text}</span>
            </li>
          ))}
        </ol>
      </section>
      <ul className="flex flex-col gap-1.5 text-body-md">
        <li>
          <Link href="/plants" className="text-primary underline-offset-2 hover:underline">
            Browse the reference plants
          </Link>
          <span className="text-fg-muted">
            : their I/O maps, scenarios, checks and a recorded run.
          </span>
        </li>
        <li>
          <Link href="/sign-up" className="text-primary underline-offset-2 hover:underline">
            Create an account
          </Link>{" "}
          <span className="text-fg-muted">
            to use the Structured Text playground with the real compiler.
          </span>
        </li>
      </ul>
      <p className="text-body-sm text-fg-muted">
        Generated logic is a draft until an engineer approves it.
      </p>
    </div>
  );
}
