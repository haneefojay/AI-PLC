import type { ReactNode } from "react";

import { AppHeader } from "@/components/shell/app-header";
import { MAIN_CONTENT_ID } from "@/components/shell/app-shell";
import { cn } from "@/lib/utils";

/**
 * Sign-in, sign-up and token pages (design spec §12.3): the header without navigation, and one
 * 400 px card high on the canvas.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-fg">
      <a
        href={`#${MAIN_CONTENT_ID}`}
        className="sr-only z-50 rounded-sm bg-primary px-3 py-1.5 text-label-md text-primary-fg focus:not-sr-only focus:absolute focus:top-1 focus:left-1"
      >
        Skip to main content
      </a>
      <AppHeader />
      <main
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
        className="flex flex-1 justify-center px-4 pt-[12vh] pb-10"
      >
        {children}
      </main>
    </div>
  );
}

export function AuthCard({
  title,
  description,
  children,
  footer,
  className,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby="auth-title"
      className={cn("flex h-fit w-full max-w-100 flex-col gap-4", className)}
    >
      <div className="flex flex-col gap-4 rounded border border-border bg-panel p-5">
        <div className="flex flex-col gap-1">
          <h1 id="auth-title" className="text-headline-md">
            {title}
          </h1>
          {description ? <p className="text-body-md text-fg-muted">{description}</p> : null}
        </div>
        {children}
      </div>
      {footer ? <div className="flex flex-col gap-1 px-1 text-body-sm">{footer}</div> : null}
    </section>
  );
}

/** The card's shape while client-only data (search params, the URL fragment) is read. */
export function AuthCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="h-64 w-full max-w-100 rounded border border-border bg-panel"
    />
  );
}
