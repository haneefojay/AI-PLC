"use client";

import {
  ChartColumnIcon,
  CpuIcon,
  ClipboardListIcon,
  CodeXmlIcon,
  FactoryIcon,
  FlaskConicalIcon,
  FolderKanbanIcon,
  SettingsIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useMe } from "@/components/session/session";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isProtectedPath } from "@/lib/session/routes";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** Items that need a session are offered only to signed-in users. */
function visibleItems(signedIn: boolean): NavItem[] {
  return NAV_ITEMS.filter((item) => signedIn || !isProtectedPath(item.href));
}

/**
 * Primary navigation. Only routes that exist are listed (frontend-complete rule 4: unavailable
 * actions are not offered). An item is current on its own route
 * and the routes below it (`/plants/tank-fill-drain` is under Plants). A project is the workspace
 * (`/projects/[id]`, F4), so there is no separate Workspace item.
 */
const NAV_ITEMS: NavItem[] = [
  { href: "/projects", label: "Projects", icon: FolderKanbanIcon },
  { href: "/playground", label: "Playground", icon: CodeXmlIcon },
  { href: "/plants", label: "Plants", icon: FactoryIcon },
  { href: "/benchmark", label: "Benchmark", icon: ChartColumnIcon },
  { href: "/targets", label: "Targets", icon: CpuIcon },
  { href: "/deployments", label: "Deployments", icon: ClipboardListIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
  ...(process.env.NODE_ENV !== "production"
    ? [{ href: "/workbench", label: "Component workbench", icon: FlaskConicalIcon }]
    : []),
];

export function NavRail() {
  const pathname = usePathname();
  const signedIn = Boolean(useMe().data);
  return (
    <nav
      aria-label="Primary"
      className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-border bg-panel py-2"
    >
      {visibleItems(signedIn).map(({ href, label, icon: Icon }) => {
        const current = pathname === href || pathname.startsWith(`${href}/`);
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
