import {
  CircleArrowRightIcon,
  CircleCheckIcon,
  CircleIcon,
  LoaderCircleIcon,
  OctagonXIcon,
  TriangleAlertIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type StatusTone = BadgeTone;

/** Default icon per tone: shape differs per meaning, so state never depends on colour alone. */
export const STATUS_ICONS: Record<StatusTone, LucideIcon> = {
  neutral: CircleIcon,
  outline: CircleIcon,
  danger: OctagonXIcon,
  warning: TriangleAlertIcon,
  success: CircleCheckIcon,
  action: CircleArrowRightIcon,
  energised: ZapIcon,
};

export interface StatusBadgeProps {
  tone: StatusTone;
  /** Visible text: always required, it carries the meaning. */
  label: string;
  /** Override the tone's default icon. */
  icon?: LucideIcon;
  /** Show a spinning icon for in-progress states (stops under reduced motion). */
  busy?: boolean;
  className?: string;
}

/** Icon + text status label in an IEC 60073 tone. */
export function StatusBadge({ tone, label, icon, busy = false, className }: StatusBadgeProps) {
  const Icon = busy ? LoaderCircleIcon : (icon ?? STATUS_ICONS[tone]);
  return (
    <Badge variant={tone} data-tone={tone} className={className}>
      <Icon aria-hidden="true" className={cn(busy && "animate-spin")} />
      {label}
    </Badge>
  );
}
