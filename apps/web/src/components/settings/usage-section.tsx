"use client";

import { useQuery } from "@tanstack/react-query";

import { budgetWords } from "@/components/agent/agent-view";
import { ErrorState } from "@/components/domain/error-state";
import { useAutosave } from "@/components/run/use-program-draft";
import { Skeleton } from "@/components/ui/skeleton";
import { usageQuery } from "@/lib/api/runs";
import { formatDateTime } from "@/lib/time";

import { SettingsSection, SubHeading } from "./settings-layout";

/** Settings → Usage (design spec §13.13): today's runs and limits, and the Autosave setting. */
export function UsageSection() {
  const usage = useQuery(usageQuery);
  const [autosave, setAutosave] = useAutosave();
  const runs = usage.data?.runs;
  const ai = budgetWords(usage.data);

  return (
    <SettingsSection id="usage" title="Usage">
      <SubHeading>Verification runs</SubHeading>
      {usage.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading usage">
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-4 w-64" />
        </div>
      ) : usage.isError || !runs ? (
        <ErrorState
          title="Could not load your usage"
          error={usage.error}
          onRetry={() => void usage.refetch()}
          retrying={usage.isFetching}
        />
      ) : (
        <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-body-md">
          <dt className="text-fg-muted">Used today</dt>
          <dd className="text-right font-mono tabular-nums">
            {runs.used_today} of {runs.daily_limit}
          </dd>
          <dt className="text-fg-muted">Remaining today</dt>
          <dd
            className={
              runs.remaining_today <= 0
                ? "text-right font-mono text-warning-text tabular-nums"
                : "text-right font-mono tabular-nums"
            }
          >
            {runs.remaining_today}
          </dd>
          <dt className="text-fg-muted">Runs at the same time</dt>
          <dd className="text-right font-mono tabular-nums">
            {runs.active} of {runs.concurrent_limit}
          </dd>
          <dt className="text-fg-muted">Long runs at the same time</dt>
          <dd className="text-right font-mono tabular-nums">
            {runs.long_active} of {runs.long_concurrent_limit}
          </dd>
          <dt className="text-fg-muted">The count resets</dt>
          <dd className="text-right">{formatDateTime(runs.resets_at)}</dd>
        </dl>
      )}
      {ai ? (
        <>
          <SubHeading>AI budget</SubHeading>
          <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-body-md">
            <dt className="text-fg-muted">Used this month</dt>
            <dd className="text-right font-mono tabular-nums">{ai.words}</dd>
          </dl>
          <p className={ai.none ? "text-body-sm text-warning-text" : "text-body-sm text-fg-muted"}>
            {ai.none
              ? "Not enough AI budget is left this month. You can still edit specs, write programs and run them."
              : "Messages to the agent and agent runs use this budget. Your own programs do not."}
          </p>
        </>
      ) : null}
      <SubHeading>Editor</SubHeading>
      <label className="flex max-w-xl items-start gap-2 text-body-md">
        <input
          type="checkbox"
          checked={autosave}
          onChange={(event) => setAutosave(event.target.checked)}
          className="mt-0.5 size-4 accent-primary"
        />
        <span className="flex flex-col gap-0.5">
          <span>Autosave drafts</span>
          <span className="text-body-sm text-fg-muted">
            On: your draft is saved to your account about a second after you stop typing, so it
            follows you to other devices. Off: nothing is sent until you save a version or run.
            Either way this browser keeps a recovery copy.
          </span>
        </span>
      </label>
    </SettingsSection>
  );
}
