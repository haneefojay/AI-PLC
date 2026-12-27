"use client";

import { lazy, Suspense } from "react";
import { notFound } from "next/navigation";
import { useQuery } from "@tanstack/react-query";

import { meQuery } from "@/lib/api/auth";
import { Button } from "@/components/ui/button";

// Keep staff components out of the customer bundle even on a deep link.
const Console = lazy(() => import("@/components/admin/console"));

export default function Page() {
  const me = useQuery({ ...meQuery, refetchOnMount: "always", refetchOnWindowFocus: "always" });
  if (me.error)
    return (
      <div role="alert">
        Could not check your session. <Button onClick={() => void me.refetch()}>Retry</Button>
      </div>
    );
  if (!me.data) return null;
  if (!me.data.platform_role) notFound();
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <Console key={me.data.user.id + me.data.platform_role} me={me.data} />
    </Suspense>
  );
}
