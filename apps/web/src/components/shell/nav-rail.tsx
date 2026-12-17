"use client";

import { CodeXmlIcon, FlaskConicalIcon, LayoutPanelLeftIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/**
 * Primary navigation. Only routes that exist are listed (frontend-complete rule 4: unavailable
 * actions are not offered); later phases add Projects, Plants and Benchmark here.
 */
const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Workspace", icon: LayoutPanelLeftIcon },
  { href: "/playground", label: "Playground", icon: CodeXmlIcon },
  ...(process.env.NODE_ENV !== "production"
    ? [{ href: "/workbench", label: "Component workbench", icon: FlaskConicalIcon }]
    : []),
];

export function NavRail() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Primary"
      className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-border bg-panel py-2"
    >
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const current = pathname === href;
        return (
          <Tooltip key={href}>
            <TooltipTrigger asChild>
              <Link
                href={href}
                aria-label={label}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "relative inline-flex size-8 items-center justify-center rounded-sm text-fg-muted transition-colors hover:bg-sunken hover:text-fg",
                  current &&
                    "bg-sunken text-fg before:absolute before:inset-y-1.5 before:-left-1.5 before:w-0.5 before:bg-fg",
                )}
              >
                <Icon aria-hidden="true" className="size-4" />
              </Link>
            </TooltipTrigger>
            <TooltipContent side="right">{label}</TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}
