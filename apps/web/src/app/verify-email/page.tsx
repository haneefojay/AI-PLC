import type { Metadata } from "next";

import { AuthLayout } from "@/components/auth/auth-layout";
import { VerifyEmailScreen } from "@/components/auth/token-screens";

export const metadata: Metadata = {
  title: "Verify email · Zoralogic",
  description: "Verify the email address of your Zoralogic account.",
};

// Design spec §12.
export default function Page() {
  return (
    <AuthLayout>
      <VerifyEmailScreen />
    </AuthLayout>
  );
}
