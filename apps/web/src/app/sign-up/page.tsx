import type { Metadata } from "next";

import { AuthLayout } from "@/components/auth/auth-layout";
import { SignUpScreen } from "@/components/auth/sign-up-screen";

export const metadata: Metadata = {
  title: "Create account · Zoralogic",
  description: "Create a Zoralogic account.",
};

// Design spec §12.
export default function Page() {
  return (
    <AuthLayout>
      <SignUpScreen />
    </AuthLayout>
  );
}
