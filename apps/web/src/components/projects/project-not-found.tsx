import { FileQuestionIcon } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/domain/empty-state";
import { Button } from "@/components/ui/button";

/** An unknown project, or one in another organisation (design spec §12.7). */
export function ProjectNotFound() {
  return (
    <EmptyState
      icon={FileQuestionIcon}
      title="Project not found"
      titleAs="h1"
      description="It does not exist, or it belongs to an organisation you are not working in. If it is in another of your organisations, switch to it first."
      action={
        <Button variant="outline" asChild>
          <Link href="/projects">Back to projects</Link>
        </Button>
      }
    />
  );
}
