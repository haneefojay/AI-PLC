import type { Metadata } from "next";

import { AuthLayout } from "@/components/auth/auth-layout";
import { MfaRecoveryScreen } from "@/components/auth/token-screens";

export const metadata: Metadata = {
  title: "Recover two-step verification · Zoralogic",
  description: "Recover two-step verification for your Zoralogic account.",
};

// Design spec §12.
export default function Page() {
  return (
    <AuthLayout>
      <MfaRecoveryScreen />
    </AuthLayout>
  );
}
