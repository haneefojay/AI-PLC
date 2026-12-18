import type { Metadata } from "next";
import { Suspense } from "react";

import { ProjectsScreen } from "@/components/projects/projects-screen";

export const metadata: Metadata = {
  title: "Projects · Zoralogic",
  description: "Projects in your active organisation.",
};

// `/projects` (frontend roadmap F3, design spec §12.6). `?q=` and `?status=` are read in the
// browser, inside the Suspense boundary.
export default function ProjectsPage() {
  return (
    <Suspense>
      <ProjectsScreen />
    </Suspense>
  );
}
