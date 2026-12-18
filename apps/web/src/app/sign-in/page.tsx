import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthLayout, AuthCardSkeleton } from "@/components/auth/auth-layout";
import { SignInScreen } from "@/components/auth/sign-in-screen";

export const metadata: Metadata = {
  title: "Sign in · Zoralogic",
  description: "Sign in to Zoralogic.",
};

// Design spec §12.
export default function Page() {
  return (
    <AuthLayout>
      <Suspense fallback={<AuthCardSkeleton />}>
        <SignInScreen />
      </Suspense>
    </AuthLayout>
  );
}
