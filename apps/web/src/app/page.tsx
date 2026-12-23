import type { Metadata } from "next";

import { Landing } from "@/components/landing/landing";

export const metadata: Metadata = {
  title: "Zoralogic",
  description:
    "PLC code, verified before it runs. Describe your process and get Structured Text checked against a simulated plant, faults included.",
};

// `/` (design spec §12.2): the landing for visitors; signed-in users go on to /projects.
export default function HomePage() {
  return <Landing />;
}
