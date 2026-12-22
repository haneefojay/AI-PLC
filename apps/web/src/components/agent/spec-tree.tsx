import type { IoSpec } from "@aiplc/ts-contracts";

import { specCounts } from "./spec-model";

const GROUPS = [
  ["questions", "Open questions"],
  ["inputs", "Inputs"],
  ["outputs", "Outputs"],
  ["steps", "Sequence"],
  ["timers", "Timers"],
  ["interlocks", "Interlocks"],
  ["assumptions", "Assumptions"],
  ["checks", "Checks"],
  ["scenarios", "Scripted scenarios"],
] as const;

/** The spec's groups with their counts, in the left pane; each opens its group in the centre. */
export function SpecTree({
  spec,
  onOpen,
}: {
  spec: IoSpec | null;
  onOpen?: (group: string) => void;
}) {
  if (!spec) {
    return (
      <p className="px-3 text-body-sm text-fg-muted">
        No spec yet. Describe your process to the agent.
      </p>
    );
  }
  const counts = specCounts(spec);
  return (
    <ul aria-label="Spec groups" className="flex flex-col">
      {GROUPS.filter(([id]) => id !== "questions" || counts.questions).map(([id, title]) => {
        const row = (
          <>
            {title}
            <span className="ml-auto font-mono text-code-sm text-fg-muted">{counts[id]}</span>
          </>
        );
        return (
          <li key={id}>
            {onOpen ? (
              <button
                type="button"
                onClick={() => onOpen(id)}
                className="flex h-6 w-full items-center px-3 pl-7 text-left text-body-md hover:bg-sunken focus-visible:-outline-offset-2"
              >
                {row}
              </button>
            ) : (
              <span className="flex h-7 items-center px-3 text-body-md">{row}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
