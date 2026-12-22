import type { Metadata } from "next";
import { Suspense } from "react";

import { ProjectWorkspaceRoute } from "@/components/run/workspace";

export const metadata: Metadata = {
  title: "Project · Zoralogic",
  description: "A project's workspace: its program, the plant it is verified against and its runs.",
};

// `/projects/[id]` (frontend roadmap F4, design spec §13). Names are not put in the title: the
// server does not know the session, so the title stays generic. `?version=` is read in the
// browser, inside the Suspense boundary.
export default function ProjectPage(props: PageProps<"/projects/[id]">) {
  return (
    <Suspense>
      <ProjectWorkspaceRoute params={props.params} />
    </Suspense>
  );
}
