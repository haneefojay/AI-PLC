import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * The type scale in globals.css (`--text-*`). tailwind-merge must know these names: otherwise it
 * takes `text-label-md` for a colour, and of a size and a colour given together it keeps only the
 * last. utils.test.ts fails when a size is missing here.
 */
export const TEXT_SIZES = [
  "headline-lg",
  "headline-md",
  "title-sm",
  "body-md",
  "body-sm",
  "label-md",
  "label-sm",
  "code-md",
  "code-sm",
];

const twMerge = extendTailwindMerge({ extend: { theme: { text: TEXT_SIZES } } });

/** Join class names, letting later Tailwind utilities override earlier conflicting ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
