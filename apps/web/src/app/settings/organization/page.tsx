import type { Metadata } from "next";

import { OrganizationScreen } from "@/components/settings/organization-screen";

export const metadata: Metadata = {
  title: "Organisation · Settings · Zoralogic",
  description: "Members, roles and invitations of your active organisation.",
};

// `/settings/organization` (frontend roadmap F3, design spec §12.9).
export default function OrganizationSettingsPage() {
  return <OrganizationScreen />;
}
