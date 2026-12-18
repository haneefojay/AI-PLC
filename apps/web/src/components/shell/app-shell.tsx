import type { ReactNode } from "react";

import { AppHeader, type AppHeaderProps } from "./app-header";
import { NavRail } from "./nav-rail";
import { VerifyEmailBanner } from "./verify-email-banner";

export const MAIN_CONTENT_ID = "main-content";

export interface AppShellProps extends AppHeaderProps {
  children: ReactNode;
  /**
   * The status bar (design spec §5.8), across the bottom of the window below the navigation and
   * the main region, so it is the page's contentinfo landmark.
   */
  statusBar?: ReactNode;
}

/** Header, navigation rail and the main region, with a skip link for keyboard users. */
export function AppShell({ children, breadcrumb, statusBar }: AppShellProps) {
  return (
    <div className="flex h-dvh min-h-0 flex-col bg-canvas text-fg">
      <a
        href={`#${MAIN_CONTENT_ID}`}
        className="sr-only z-50 rounded-sm bg-primary px-3 py-1.5 text-label-md text-primary-fg focus:not-sr-only focus:absolute focus:top-1 focus:left-1"
      >
        Skip to main content
      </a>
      <AppHeader breadcrumb={breadcrumb} />
      <VerifyEmailBanner />
      <div className="flex min-h-0 flex-1">
        <NavRail />
        <main id={MAIN_CONTENT_ID} tabIndex={-1} className="flex min-w-0 flex-1 flex-col">
          {children}
        </main>
      </div>
      {statusBar}
    </div>
  );
}
