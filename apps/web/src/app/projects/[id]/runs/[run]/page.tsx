import type { Metadata } from "next";
import { Suspense } from "react";

import { RunRoute } from "@/components/run/workspace";

export const metadata: Metadata = {
  title: "Run · Zoralogic",
  description: "A verification run: its live stages, its report and the version it verified.",
};

// `/projects/[id]/runs/[run]` (frontend roadmap F4, design spec §13.9): the workspace with the
// run pinned. The editor's draft is never replaced by opening a run.
export default function RunPage(props: PageProps<"/projects/[id]/runs/[run]">) {
  return (
    <Suspense>
      <RunRoute params={props.params} />
    </Suspense>
  );
}
