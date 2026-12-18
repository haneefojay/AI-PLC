import type { Metadata } from "next";

import { AuthLayout } from "@/components/auth/auth-layout";
import { AcceptInvitationScreen } from "@/components/auth/token-screens";

export const metadata: Metadata = {
  title: "Join an organisation · Zoralogic",
  description: "Accept an invitation to a Zoralogic organisation.",
};

// Design spec §12.
export default function Page() {
  return (
    <AuthLayout>
      <AcceptInvitationScreen />
    </AuthLayout>
  );
}
