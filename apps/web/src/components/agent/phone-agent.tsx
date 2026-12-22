"use client";

import { useQuery } from "@tanstack/react-query";

import { DraftLabel } from "@/components/domain/draft-label";
import { StatusBadge } from "@/components/domain/status-badge";
import { specQuery } from "@/lib/api/spec";

import { SpecConversation } from "./spec-conversation";
import { SpecEditor } from "./spec-editor";
import { isConfirmed } from "./spec-model";

/** The conversation and the spec, read-only, for a narrow window (design spec §14.5). */
export function PhoneSpec({
  projectId,
  plantName,
}: {
  projectId: string;
  plantName: (id: string) => string;
}) {
  const { data } = useQuery(specQuery(projectId));
  // Nothing described, or it could not be read: the run history below still works.
  if (!data || (!data.draft && !data.messages.length)) return null;
  const confirmed = isConfirmed(data.draft, data.plant_id, data.versions);
  return (
    <>
      {data.messages.length ? (
        <details className="border-b border-border bg-panel">
          <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-title-sm">
            Conversation
          </summary>
          <div className="px-3 pb-3">
            <SpecConversation messages={data.messages} pending={null} />
          </div>
        </details>
      ) : null}
      {data.draft ? (
        <details className="border-b border-border bg-panel">
          <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-title-sm">
            Spec{" "}
            <StatusBadge
              tone={confirmed ? "neutral" : "action"}
              label={confirmed ? `v${data.versions.length} confirmed` : "Not confirmed"}
              className="ml-1 align-middle"
            />
          </summary>
          <div className="px-3">
            <DraftLabel />
          </div>
          <SpecEditor
            spec={data.draft}
            readOnly
            plantName={data.plant_id ? plantName(data.plant_id) : null}
            problems={[]}
            onEdit={() => {}}
          />
        </details>
      ) : null}
    </>
  );
}
