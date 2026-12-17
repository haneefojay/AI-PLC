import type { Metadata } from "next";

import { PlantCatalogue } from "@/components/plants/plant-catalogue";

export const metadata: Metadata = {
  title: "Plants · Zoralogic",
  description: "Reference plants that PLC programs are verified against.",
};

// The plant catalogue (frontend roadmap F2, design spec §11.2).
export default function PlantsPage() {
  return <PlantCatalogue />;
}
