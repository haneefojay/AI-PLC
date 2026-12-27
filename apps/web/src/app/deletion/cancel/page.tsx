import type { Metadata } from "next";

import { AuthLayout } from "@/components/auth/auth-layout";
import { CancelDeletionScreen } from "@/components/auth/token-screens";

export const metadata: Metadata = {
  title: "Cancel account deletion · Zoralogic",
  description: "Cancel account deletion for your Zoralogic account.",
};

// Design spec §12.
export default function Page() {
  return (
    <AuthLayout>
      <CancelDeletionScreen />
    </AuthLayout>
  );
}
