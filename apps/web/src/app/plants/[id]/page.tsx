import type { Metadata } from "next";
import { Suspense } from "react";

import { PlantDetailRoute } from "@/components/plants/plant-detail";

export async function generateMetadata(props: PageProps<"/plants/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  return {
    title: `${id} · Plants · Zoralogic`,
    description: "A reference plant, its I/O map, scenarios and assertions, and its golden trace.",
  };
}

// A plant and its golden trace played back (frontend roadmap F2, design spec §11.3). The route
// parameters and `?scenario=` are read inside the Suspense boundary, in the browser, so a link
// opens the same run.
export default function PlantPage(props: PageProps<"/plants/[id]">) {
  return (
    <Suspense>
      <PlantDetailRoute params={props.params} />
    </Suspense>
  );
}
