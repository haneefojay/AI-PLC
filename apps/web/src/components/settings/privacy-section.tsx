"use client";

import { useQuery } from "@tanstack/react-query";
import { ErrorState } from "@/components/domain/error-state";
import { DataControls } from "@/components/policy/data-controls";
import { PolicyLinks } from "@/components/policy/documents";
import { Skeleton } from "@/components/ui/skeleton";
import { api, unwrap } from "@/lib/api/client";
import { formatDateTime } from "@/lib/time";
import { SettingsSection, SubHeading } from "./settings-layout";

export function PrivacySection() {
  const history = useQuery({
    queryKey: ["policy-history"],
    queryFn: ({ signal }) => unwrap(api.GET("/v1/me/terms", { signal, cache: "no-store" })),
  });
  return (
    <SettingsSection id="privacy" title="Privacy and data">
      <PolicyLinks />
      <SubHeading>Acceptance history</SubHeading>
      {history.isPending ? (
        <Skeleton aria-label="Loading history" className="h-8 w-full" />
      ) : history.isError ? (
        <ErrorState
          title="Could not load policy history"
          error={history.error}
          onRetry={() => void history.refetch()}
        />
      ) : history.data.length ? (
        <ul>
          {history.data.map((row) => (
            <li key={row.terms_version + ":" + row.privacy_version}>
              Terms {row.terms_version} · Privacy {row.privacy_version} ·{" "}
              {row.accepted_at && formatDateTime(row.accepted_at)}
            </li>
          ))}
        </ul>
      ) : (
        <p>No policies accepted yet.</p>
      )}
      <SubHeading>Personal data</SubHeading>
      <DataControls />
    </SettingsSection>
  );
}
