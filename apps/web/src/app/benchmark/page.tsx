import type { Metadata } from "next";

import { BenchmarkPage } from "@/components/benchmark/benchmark-page";

export const metadata: Metadata = {
  title: "Benchmark · Zoralogic",
  description: "How much the verification loop adds to what an AI model writes by itself.",
};

// `/benchmark` (frontend roadmap F7 and F11, design spec §19). Published results only.
export default function Benchmark() {
  return <BenchmarkPage />;
}
