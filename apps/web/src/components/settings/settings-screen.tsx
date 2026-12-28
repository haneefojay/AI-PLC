"use client";

import { PrivacySection } from "./privacy-section";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/components/session/session";

import { AccountSection } from "./account-section";
import { SecuritySection } from "./security-section";
import { SessionsSection } from "./sessions-section";
import { SettingsLayout } from "./settings-layout";
import { UsageSection } from "./usage-section";

/** `/settings` (design spec §12.8): account, security, sessions, usage and the Autosave setting. */
export function SettingsScreen() {
  const me = useMe();
  return (
    <SettingsLayout current="account" title="Settings">
      {me.data ? (
        <>
          <AccountSection />
          <SecuritySection />
          <SessionsSection />
          <UsageSection />
          <PrivacySection />
        </>
      ) : (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading settings">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      )}
    </SettingsLayout>
  );
}
