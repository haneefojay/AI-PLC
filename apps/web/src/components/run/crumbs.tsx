import type { Project } from "@aiplc/ts-contracts";
import Link from "next/link";

import { ProjectMenu } from "@/components/projects/project-menu";

/** "Projects / Motor start/stop ▾ / Run of v4, 10:14" (design spec §13.1, §13.9). */
export function Crumbs({
  project,
  runLabel,
}: {
  project: Project | null;
  runLabel: string | null;
}) {
  return (
    <>
      <Link
        href="/projects"
        className="text-fg-muted underline-offset-2 hover:underline max-md:sr-only"
      >
        Projects
      </Link>
      <span aria-hidden="true" className="text-fg-muted max-md:hidden">
        /
      </span>
      {project ? (
        <ProjectMenu project={project} current={runLabel === null} />
      ) : (
        <span className="text-fg-muted">…</span>
      )}
      {runLabel ? (
        <>
          <span aria-hidden="true" className="text-fg-muted">
            /
          </span>
          <span aria-current="page" className="min-w-0 truncate text-fg">
            {runLabel}
          </span>
        </>
      ) : null}
    </>
  );
}
