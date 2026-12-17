import type { Metadata } from "next";
import { notFound } from "next/navigation";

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
    <main className="flex flex-1 flex-col gap-4 p-6">
      <h1 className="text-xl font-semibold">Component workbench</h1>
      <p>Primitives appear here once the design system is approved.</p>
    </main>
  );
}
