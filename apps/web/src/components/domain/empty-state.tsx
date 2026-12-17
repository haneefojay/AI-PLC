import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  /** What this area will hold and how to fill it. */
  description?: ReactNode;
  /** The one action that fills it, if the user can take it here. */
  action?: ReactNode;
  className?: string;
}

/** An empty data view: says what belongs here and offers the next step. Left-aligned, compact. */
export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn("flex max-w-md flex-col items-start gap-2 p-4", className)}
    >
      {Icon ? <Icon aria-hidden="true" className="size-5 text-fg-muted" /> : null}
      <p className="text-title-sm text-fg">{title}</p>
      {description ? <p className="text-body-md text-fg-muted">{description}</p> : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
