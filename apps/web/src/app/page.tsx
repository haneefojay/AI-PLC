import type { Metadata } from "next";

import { AuthLayout } from "@/components/auth/auth-layout";
import { Landing } from "@/components/landing/landing";

export const metadata: Metadata = {
  title: "Zoralogic",
  description: "Describe a process. Get PLC logic verified against a simulated plant.",
};

// `/` (design spec §12.2): the landing for visitors; signed-in users go on to /projects.
export default function HomePage() {
  return (
    <AuthLayout>
      <Landing />
    </AuthLayout>
  );
}
