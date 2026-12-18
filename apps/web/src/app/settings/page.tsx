import type { Metadata } from "next";

import { SettingsScreen } from "@/components/settings/settings-screen";

export const metadata: Metadata = {
  title: "Settings · Zoralogic",
  description: "Your account, security and sessions.",
};

// `/settings` (frontend roadmap F3, design spec §12.8).
export default function SettingsPage() {
  return <SettingsScreen />;
}
