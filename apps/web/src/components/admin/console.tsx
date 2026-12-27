import type { Me } from "@aiplc/ts-contracts";
import {
  ArrowLeft,
  Building2,
  ChartNoAxesCombined,
  Clock3,
  Cpu,
  ListChecks,
  MailPlus,
  PanelsTopLeft,
  ScrollText,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { notFound, usePathname } from "next/navigation";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { AccountMenu } from "@/components/shell/header-session";
import { ZoralogicMark } from "@/components/brand/zoralogic-mark";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { api, unwrap } from "@/lib/api/client";
import { isApiError } from "@/lib/api/errors";
import { useMediaQuery } from "@/lib/use-media-query";
import { useOnlineStatus } from "@/lib/use-online-status";
import { MfaVerifyDialog } from "./actions";
import { Data, group, link, Operator, Rows, stack, useRead, utc, Pane, Title } from "./shared";
import { Directory, UserDetail, OrgDetail } from "./directory";
import { Overview, Platform, Usage, Beta } from "./platform";
import { Runs, Deployments, Audit } from "./activity";

const sections = [
  ["", "Overview", PanelsTopLeft],
  ["users", "Users", Users],
  ["organizations", "Organisations", Building2],
  ["runs", "Runs", ListChecks],
  ["usage", "Usage and cost", ChartNoAxesCombined],
  ["deployments", "Deployments", Cpu],
  ["platform", "Platform controls", SlidersHorizontal],
  ["beta", "Beta invitations", MailPlus],
  ["audit", "Audit log", ScrollText],
  ["staff", "Staff", Shield],
] as const;
export function remaining(deadline: string | null, now: number) {
  const s = deadline ? Math.ceil((Date.parse(deadline) - now) / 1000) : 0;
  return s > 0
    ? [Math.floor(s / 60), s % 60].map((v) => String(v).padStart(2, "0")).join(":")
    : null;
}
function AdminFrame({
  me,
  section,
  read,
  write,
  children,
}: {
  me: Me;
  section: string;
  read: string | null;
  write: string | null;
  children: ReactNode;
}) {
  const online = useOnlineStatus();
  return (
    <div className="flex h-dvh flex-col bg-canvas text-body-md text-fg">
      <a href="#admin-content" className="sr-only focus:not-sr-only">
        Skip to main content
      </a>
      <header className="flex min-h-11 flex-wrap items-center gap-3 border-b border-border-strong bg-panel px-4 py-1">
        <div className="hidden items-center gap-2 border-r pr-4 text-headline-md lg:flex">
          <ZoralogicMark />
          Zoralogic
        </div>
        <div className={group + " font-semibold"}>
          <ShieldCheck size={16} />
          Admin console · {me.platform_role === "administrator" ? "Administrator" : "Support"}
        </div>
        <div className="ml-auto hidden items-center gap-3 text-body-sm lg:flex">
          <Clock3 size={16} />
          Read <code>{read ?? "Verification required"}</code> Write{" "}
          <code>{write ?? "Verification required"}</code>
        </div>
        <ThemeToggle />
        <Link href="/projects" className={group}>
          <ArrowLeft size={16} />
          Back to product
        </Link>
        <AccountMenu />
      </header>
      {!online && (
        <p role="status" className="bg-warning-surface p-2 text-warning-text">
          Disconnected · Changes disabled
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <nav
          aria-label="Console"
          className="flex shrink-0 gap-1 overflow-auto border-b bg-panel p-2 lg:w-46 lg:flex-col lg:border-r lg:border-b-0 lg:py-4 xl:w-50"
        >
          {sections.map(([slug, name, Icon]) =>
            slug === "beta" && me.platform_role !== "administrator" ? null : (
              <Link
                key={slug}
                prefetch={false}
                href={slug ? "/admin/" + slug : "/admin"}
                aria-current={section === slug ? "page" : undefined}
                className={
                  "flex items-center gap-2 rounded-sm border-l-3 px-2 py-2 whitespace-nowrap hover:bg-sunken " +
                  (section === slug
                    ? "border-primary bg-sunken font-semibold [&_svg]:text-primary"
                    : "border-transparent")
                }
              >
                <Icon size={16} />
                {name}
              </Link>
            ),
          )}
        </nav>
        <main tabIndex={-1} id="admin-content" className="min-w-0 flex-1 overflow-auto p-4 xl:p-6">
          <div className={stack + " mx-auto max-w-[1500px]"}>
            <p className="text-fg-muted lg:hidden">Read-only at this width.</p>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
export default function Console({ me }: { me: Me }) {
  const path = usePathname();
  const [section = "", id, ...extra] = path.split("/").slice(2);
  const [now, setNow] = useState(() => Date.now());
  const [cancelled, setCancelled] = useState(false);
  const [challenge, setChallenge] = useState(false);
  const canWrite = useMediaQuery("(min-width: 1024px)");
  const administrator = me.platform_role === "administrator";
  const read = challenge ? null : remaining(me.admin_read_expires_at, now);
  const write = remaining(me.admin_write_expires_at, now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const operator = {
    administrator,
    canWrite,
    requestProof: setChallenge,
    scope: me.user.id,
    staffIds: new Set<string>(),
  };
  if (
    extra.length ||
    (id && section !== "users" && section !== "organizations") ||
    !sections.some(([s]) => s === section)
  )
    notFound();
  return (
    <Operator.Provider value={operator}>
      <AdminFrame {...{ me, section, read, write }}>
        {!me.user.mfa_enabled ? (
          <p>
            Two-step verification is required.{" "}
            <Link className={link} href="/settings">
              Set up an authenticator
            </Link>
          </p>
        ) : !read ? (
          <>
            <Title>Verification required</Title>
            <Button className="w-fit" onClick={() => setCancelled(false)}>
              Verify access
            </Button>
            <Dialog open={!cancelled} onOpenChange={(open) => setCancelled(!open)}>
              <DialogContent showCloseButton={false}>
                <MfaVerifyDialog
                  write={false}
                  operatorId={me.user.id}
                  cancel={() => setCancelled(true)}
                  verified={() => {
                    setChallenge(false);
                    setNow(Date.now());
                    setCancelled(false);
                  }}
                />
              </DialogContent>
            </Dialog>
          </>
        ) : (
          <Access operator={operator} section={section} id={id} />
        )}
      </AdminFrame>
    </Operator.Provider>
  );
}
export function Access({
  operator,
  section,
  id,
}: {
  operator: React.ContextType<typeof Operator>;
  section: string;
  id?: string;
}) {
  const staff = useRead(["staff"], (signal) => unwrap(api.GET("/v1/admin/staff", { signal })));
  if (isApiError(staff.error) && staff.error.status === 404) notFound();
  return (
    <Data query={staff}>
      {(records) => {
        const views: Record<string, ReactNode> = {
          "": <Overview />,
          users: id ? <UserDetail id={id} /> : <Directory />,
          organizations: id ? <OrgDetail id={id} /> : <Directory organizations />,
          runs: <Runs />,
          usage: <Usage />,
          deployments: <Deployments />,
          platform: <Platform />,
          beta: operator.administrator ? <Beta /> : <p role="alert">Access denied.</p>,
          audit: <Audit />,
          staff: (
            <>
              <Title>Staff</Title>
              <Pane title="Platform roles">
                <Rows
                  heads={["Account", "Role", "Granted (UTC)"]}
                  rows={records.map((r) => [r.email, r.role, utc(r.granted_at)])}
                />
                <p className="p-3 text-fg-muted">
                  Roles can only be changed from the server command line.
                </p>
              </Pane>
            </>
          ),
        };
        return (
          <Operator.Provider
            key={section + id}
            value={{ ...operator, staffIds: new Set(records.map((r) => r.user_id)) }}
          >
            {views[section]}
          </Operator.Provider>
        );
      }}
    </Data>
  );
}
