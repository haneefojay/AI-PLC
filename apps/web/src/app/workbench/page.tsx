import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AppShell } from "@/components/shell/app-shell";
import { Workbench } from "@/components/workbench/workbench";

export const metadata: Metadata = {
  title: "Component workbench · Zoralogic",
  robots: { index: false },
};

// Development-only component workbench (frontend roadmap F0). Production builds return 404.
export default function WorkbenchPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return (
    <AppShell>
      <div className="min-h-0 flex-1 overflow-auto">
        <Workbench />
      </div>
    </AppShell>
  );
}
