"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { lazy, Suspense, type ReactNode } from "react";
import { meQuery } from "@/lib/api/auth";
import { isProtectedPath } from "@/lib/session/routes";
import { useHydrated } from "@/lib/use-platform";
import { ErrorState } from "@/components/domain/error-state";
import { Skeleton } from "@/components/ui/skeleton";

const Review = lazy(() => import("./review"));
function Loading() {
  return (
    <main aria-busy="true" aria-label="Loading account" className="p-4">
      <Skeleton className="h-12 w-full" />
    </main>
  );
}
function Access({ children }: { children: ReactNode }) {
  const path = usePathname();
  const me = useQuery(meQuery);
  const ready = useHydrated();
  const invitation = path === "/invitations/accept";
  if (!isProtectedPath(path) && !invitation) return children;
  if (!ready || me.isPending) return <Loading />;
  if (me.isError && !me.data)
    return (
      <main className="p-5">
        <ErrorState
          title="Could not check your account"
          error={me.error}
          onRetry={() => void me.refetch()}
        />
      </main>
    );
  if (!me.data) return invitation ? children : <Loading />;
  if (!me.data.policy.accepted_at) return <Review me={me.data} />;
  return children;
}
export function PolicyGate({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Loading />}>
      <Access>{children}</Access>
    </Suspense>
  );
}
