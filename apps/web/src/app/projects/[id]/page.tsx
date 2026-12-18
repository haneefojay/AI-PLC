import type { Metadata } from "next";
import { Suspense } from "react";

import { ProjectOverviewRoute } from "@/components/projects/project-overview";

export const metadata: Metadata = {
  title: "Project · Zoralogic",
  description: "A project: its description, and from F4 its spec, programs and runs.",
};

// `/projects/[id]` (frontend roadmap F3, design spec §12.7). Names are not put in the title:
// the server does not know the session, so the title stays generic.
export default function ProjectPage(props: PageProps<"/projects/[id]">) {
  return (
    <Suspense>
      <ProjectOverviewRoute params={props.params} />
    </Suspense>
  );
}
