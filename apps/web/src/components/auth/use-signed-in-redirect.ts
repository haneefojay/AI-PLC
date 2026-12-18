"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useMe } from "@/components/session/session";

/** Sends a signed-in visitor on to `destination` (sign-in, sign-up and the landing page). */
export function useSignedInRedirect(destination: string): { checking: boolean } {
  const me = useMe();
  const router = useRouter();
  const signedIn = Boolean(me.data);
  useEffect(() => {
    if (signedIn) router.replace(destination);
  }, [signedIn, destination, router]);
  return { checking: me.isPending || signedIn };
}
