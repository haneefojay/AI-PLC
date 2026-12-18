"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/components/session/session";

import { AccountSection } from "./account-section";
import { SecuritySection } from "./security-section";
import { SessionsSection } from "./sessions-section";
import { SettingsLayout, SettingsSection } from "./settings-layout";

/** `/settings` (design spec §12.8): account, security, sessions and a usage placeholder. */
export function SettingsScreen() {
  const me = useMe();
  return (
    <SettingsLayout current="account" title="Settings">
      {me.data ? (
        <>
          <AccountSection />
          <SecuritySection />
          <SessionsSection />
          <SettingsSection id="usage" title="Usage">
            <p className="text-body-md text-fg-muted">
              Usage and limits arrive with verification runs and the agent.
            </p>
          </SettingsSection>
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
