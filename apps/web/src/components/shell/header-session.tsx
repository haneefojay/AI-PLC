"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BuildingIcon, CheckIcon, ChevronDownIcon, LogOutIcon, SettingsIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { CreateOrganizationDialog } from "@/components/account/create-organization-dialog";
import { initials, ROLE_LABELS } from "@/components/account/role";
import { hasPlaygroundDraft } from "@/components/playground/playground-store";
import { hasUnsyncedLocalCopies } from "@/lib/drafts/local-drafts";
import { useMe, useSignOut } from "@/components/session/session";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { meKey, setActiveOrganization } from "@/lib/api/auth";
import { isApiError } from "@/lib/api/errors";

/**
 * The signed-in part of the header (design spec §12.5): organisation switcher and account menu;
 * signed out, the way in.
 */
export function HeaderSession() {
  const me = useMe();
  const pathname = usePathname();
  if (me.isPending) return <span className="w-24" aria-hidden="true" />;
  if (!me.data) {
    if (pathname === "/sign-in" || pathname === "/sign-up") return null;
    return (
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/sign-in">Sign in</Link>
        </Button>
        <Button size="sm" variant={pathname === "/" ? "default" : "outline"} asChild>
          <Link href="/sign-up">Create account</Link>
        </Button>
      </div>
    );
  }
  return (
    <>
      <OrganizationSwitcher />
      <AccountMenu />
    </>
  );
}

function OrganizationSwitcher() {
  const me = useMe().data;
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const [creating, setCreating] = useState(false);
  const switchTo = useMutation({
    mutationFn: setActiveOrganization,
    onSuccess: async (next) => {
      queryClient.setQueryData(meKey, next);
      // Everything else belongs to the previous organisation.
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      // Projects belong to one organisation: leave a project page for the list.
      if (pathname.startsWith("/projects/")) router.push("/projects");
    },
    onError: (error) => {
      toast.error("Could not switch organisation", {
        description: isApiError(error) ? error.message : undefined,
      });
    },
  });
  if (!me) return null;
  const active = me.memberships.find((m) => m.organization.id === me.active_organization_id);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="max-w-64"
            aria-label={`Organisation: ${active ? active.organization.name + " " + (active.organization.personal ? "Personal" : ROLE_LABELS[active.role]) : "No organisation"}. Switch organisation`}
          >
            <BuildingIcon aria-hidden="true" className="text-fg-muted" />
            <span className="truncate max-md:sr-only">
              {active?.organization.name ?? "No organisation"}{" "}
            </span>
            {active ? (
              <Badge variant="outline" className="font-normal max-md:hidden">
                {active.organization.personal ? "Personal" : ROLE_LABELS[active.role]}
              </Badge>
            ) : null}
            <ChevronDownIcon aria-hidden="true" className="text-fg-muted" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="text-body-sm text-fg-muted">
            Your organisations
          </DropdownMenuLabel>
          {me.memberships.map((m) => {
            const current = m.organization.id === me.active_organization_id;
            return (
              <DropdownMenuItem
                key={m.organization.id}
                disabled={switchTo.isPending}
                onSelect={() => {
                  if (!current) switchTo.mutate(m.organization.id);
                }}
                aria-current={current ? "true" : undefined}
              >
                <CheckIcon aria-hidden="true" className={current ? "text-fg" : "invisible"} />
                <span className="min-w-0 flex-1 truncate">{m.organization.name}</span>
                <span className="text-body-sm text-fg-muted">
                  {m.organization.personal ? "Personal" : ROLE_LABELS[m.role]}
                </span>
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCreating(true)}>
            Create team organisation…
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/settings/organization">Organisation settings</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CreateOrganizationDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={() => {
          queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
          router.push("/projects");
        }}
      />
    </>
  );
}

export function AccountMenu() {
  const me = useMe().data;
  const signOut = useSignOut();
  /** What would be lost: null when nothing exists only in this browser (auth.md §12.2). */
  const [confirming, setConfirming] = useState<"playground" | "local" | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  if (!me) return null;
  const start = async () => {
    const drafts = await hasUnsyncedLocalCopies();
    if (drafts || hasPlaygroundDraft()) {
      setConfirming(drafts ? "local" : "playground");
      return;
    }
    setSigningOut(true);
    void signOut();
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="rounded-full"
            aria-label={`Account: ${me.user.display_name}, ${initials(me.user.display_name)}`}
          >
            <span
              aria-hidden="true"
              className="inline-flex size-7 items-center justify-center rounded-full border border-border bg-sunken text-label-sm text-fg"
            >
              {initials(me.user.display_name)}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="grid gap-0.5">
            <span className="truncate text-title-sm">{me.user.display_name}</span>
            <span className="truncate text-body-sm font-normal text-fg-muted">{me.user.email}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/settings">
              <SettingsIcon aria-hidden="true" />
              Settings
            </Link>
          </DropdownMenuItem>
          {me.platform_role && (
            <DropdownMenuItem asChild>
              <Link href="/admin" prefetch={false}>
                Admin console
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={signingOut} onSelect={() => void start()}>
            <LogOutIcon aria-hidden="true" />
            {signingOut ? "Signing out" : "Sign out"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            {confirming === "local" ? (
              <>
                <AlertDialogTitle>
                  Sign out and discard changes that are only in this browser?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Some program changes were not saved to your draft or as a version (Autosave off,
                  or offline). They are removed when you sign out. Open the project and save them
                  first if you need them.
                </AlertDialogDescription>
              </>
            ) : (
              <>
                <AlertDialogTitle>Sign out and discard the playground draft?</AlertDialogTitle>
                <AlertDialogDescription>
                  Your playground file is kept only in this browser and is removed when you sign
                  out. Copy it from the playground first if you need it.
                </AlertDialogDescription>
              </>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setSigningOut(true);
                void signOut();
              }}
            >
              Sign out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
