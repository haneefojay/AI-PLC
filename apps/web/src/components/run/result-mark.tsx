import { CircleCheckIcon, CircleDashedIcon, CircleIcon, OctagonXIcon } from "lucide-react";

import { NOT_TRIGGERED_DETAIL, type ResultStatus } from "./assertion-results";

const MARKS: Record<ResultStatus, { icon: typeof CircleIcon; className: string }> = {
  passed: { icon: CircleCheckIcon, className: "text-success-text" },
  failed: { icon: OctagonXIcon, className: "text-danger-text" },
  not_triggered: { icon: CircleDashedIcon, className: "text-fg-muted" },
  pending: { icon: CircleIcon, className: "text-fg-muted" },
  not_run: { icon: CircleIcon, className: "text-fg-muted" },
};

/** An assertion's result as an icon and words; colour only for passed and failed. */
export function ResultMark({
  status,
  words,
  className,
}: {
  status: ResultStatus;
  words: string;
  className?: string;
}) {
  const { icon: Icon, className: tone } = MARKS[status];
  return (
    <span
      data-status={status}
      title={status === "not_triggered" ? NOT_TRIGGERED_DETAIL : undefined}
      // Joined, not merged: cn() takes the type tokens (text-label-md) for colours and would drop
      // the tone.
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap ${tone} ${className ?? ""}`}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {words}
    </span>
  );
}
