import Link from "next/link";
import type { ReactNode } from "react";

import { ThemeToggle } from "@/components/theme/theme-toggle";

import { cn } from "@/lib/utils";

import { ApiStatus } from "./api-status";
import { HeaderSession } from "./header-session";
import { HeaderUsage } from "./header-usage";

export interface AppHeaderProps {
  /** Breadcrumb for the current context (project ▸ program), filled from F3. */
  breadcrumb?: ReactNode;
}

/** The 40 px application header: product, context, live status, theme and the session. */
export function AppHeader({ breadcrumb }: AppHeaderProps) {
  return (
    <header className="flex h-10 shrink-0 items-center gap-3 border-b border-border bg-panel px-3">
      <Link href="/" className="flex items-center gap-2 rounded-sm text-headline-md text-fg">
        <ZoralogicMark />
        <span className={cn(breadcrumb && "max-md:sr-only")}>Zoralogic</span>
      </Link>
      {breadcrumb ? (
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-body-md">
          <span aria-hidden="true" className="text-fg-muted">
            /
          </span>
          {breadcrumb}
        </nav>
      ) : null}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <HeaderUsage />
        <ApiStatus />
        <ThemeToggle />
        <HeaderSession />
      </div>
    </header>
  );
}

/** Product mark: a ladder rung between two power rails. Decorative: the name is next to it. */
function ZoralogicMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 16"
      className="h-4 w-5 text-primary"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
    >
      <path d="M2 1v14M18 1v14M2 8h4M14 8h4M8 4v8M12 4v8" />
    </svg>
  );
}
