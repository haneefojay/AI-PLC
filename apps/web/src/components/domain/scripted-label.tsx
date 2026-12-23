import { ClapperboardIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";

/** `scripted` of a run or a program version (runs.md §10b). */
export type Scripted = boolean | null;

/** The label's words; null when there is nothing to say: a real model, or an engineer's work. */
export function scriptedWords(scripted: Scripted | undefined): string | null {
  if (scripted === undefined || scripted === false) return null;
  return scripted ? "Scripted model" : "Model not recorded";
}

/**
 * Says that stored answers stood in for an AI model (design spec §16.1). It comes from what was
 * stored with the run or version, never from the current settings. Neutral: it informs, and it is
 * neither a result nor a warning.
 */
export function ScriptedLabel({
  scripted,
  className,
}: {
  scripted: Scripted | undefined;
  className?: string;
}) {
  const words = scriptedWords(scripted);
  if (!words) return null;
  return (
    <Badge variant="outline" data-slot="scripted-label" className={className}>
      <ClapperboardIcon aria-hidden="true" />
      {words}
    </Badge>
  );
}
