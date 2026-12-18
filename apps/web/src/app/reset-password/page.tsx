import type { Metadata } from "next";

import { AuthLayout } from "@/components/auth/auth-layout";
import { ResetPasswordScreen } from "@/components/auth/token-screens";

export const metadata: Metadata = {
  title: "Set a new password · Zoralogic",
  description: "Set a new password for your Zoralogic account.",
};

// Design spec §12.
export default function Page() {
  return (
    <AuthLayout>
      <ResetPasswordScreen />
    </AuthLayout>
  );
}
