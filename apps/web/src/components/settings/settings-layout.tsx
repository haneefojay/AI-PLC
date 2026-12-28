"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { AppShell } from "@/components/shell/app-shell";
import { cn } from "@/lib/utils";

export const ACCOUNT_SECTIONS = [
  { id: "account", label: "Account" },
  { id: "security", label: "Security" },
  { id: "sessions", label: "Sessions" },
  { id: "usage", label: "Usage" },
  { id: "privacy", label: "Privacy and data" },
] as const;

/** `/settings` and `/settings/organization` (design spec §12.8): section list and content. */
export function SettingsLayout({
  current,
  title,
  children,
}: {
  current: "account" | "organization";
  title: string;
  children: ReactNode;
}) {
  return (
    <AppShell
      breadcrumb={
        <>
          {current === "organization" ? (
            <>
              <Link href="/settings" className="text-fg-muted underline-offset-2 hover:underline">
                Settings
              </Link>
              <span aria-hidden="true" className="text-fg-muted">
                /
              </span>
              <span aria-current="page" className="text-fg">
                Organisation
              </span>
            </>
          ) : (
            <span aria-current="page" className="text-fg">
              Settings
            </span>
          )}
        </>
      }
    >
      <div className="flex min-h-0 flex-1 overflow-auto">
        <nav
          aria-label="Settings"
          className="sticky top-0 hidden w-50 shrink-0 flex-col gap-0.5 self-start p-3 md:flex"
        >
          {ACCOUNT_SECTIONS.map((s) => (
            <Link
              key={s.id}
              href={current === "account" ? `#${s.id}` : `/settings#${s.id}`}
              className="rounded-sm px-2 py-1 text-body-md text-fg-muted hover:bg-sunken hover:text-fg"
            >
              {s.label}
            </Link>
          ))}
          <Link
            href="/settings/organization"
            aria-current={current === "organization" ? "page" : undefined}
            className={cn(
              "rounded-sm px-2 py-1 text-body-md text-fg-muted hover:bg-sunken hover:text-fg",
              current === "organization" && "bg-sunken text-fg",
            )}
          >
            Organisation
          </Link>
        </nav>
        <div className="flex max-w-180 min-w-0 flex-1 flex-col gap-4 p-4">
          <h1 className="text-headline-lg">{title}</h1>
          {children}
        </div>
      </div>
    </AppShell>
  );
}

/** A settings section: a panel with a 32 px header. */
export function SettingsSection({
  id,
  title,
  description,
  actions,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-4 rounded border border-border bg-panel"
    >
      <div className="flex min-h-8 items-center gap-2 border-b border-border px-4 py-1.5">
        <h2 id={`${id}-title`} className="text-title-sm">
          {title}
        </h2>
        {actions ? <div className="ml-auto flex items-center gap-2">{actions}</div> : null}
      </div>
      <div className="flex flex-col gap-4 px-4 py-3">
        {description ? <p className="text-body-md text-fg-muted">{description}</p> : null}
        {children}
      </div>
    </section>
  );
}

/** A sub-heading inside a section. */
export function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="text-title-sm">{children}</h3>;
}
