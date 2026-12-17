import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Small labels. Semantic tones follow IEC 60073 and must always carry text (and, in
 * `StatusBadge`, an icon): never use a tone for decoration.
 */
const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-sm border px-1.5 py-px text-label-sm whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        neutral: "border-border bg-sunken text-fg",
        outline: "border-border-strong text-fg",
        danger: "border-danger-border bg-danger-surface text-danger-text",
        warning: "border-warning-border bg-warning-surface text-warning-text",
        success: "border-success-border bg-success-surface text-success-text",
        action: "border-action-border bg-action-surface text-action-text",
        energised: "border-energised-border bg-energised-surface text-energised-text",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

function Badge({
  className,
  variant = "neutral",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span";

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants, type BadgeTone };
