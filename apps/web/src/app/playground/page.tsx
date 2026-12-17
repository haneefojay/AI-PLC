import type { Metadata } from "next";

import { Playground } from "@/components/playground/playground";

export const metadata: Metadata = {
  title: "Playground · Zoralogic",
  description:
    "Write IEC 61131-3 Structured Text and check it with the real compiler, with errors on their lines.",
};

// The Structured Text playground (frontend roadmap F1, design spec §6).
export default function PlaygroundPage() {
  return <Playground />;
}
