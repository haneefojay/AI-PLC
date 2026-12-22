"use client";

import {
  CableIcon,
  ChevronDownIcon,
  FileCode2Icon,
  PlayIcon,
  SquareIcon,
  TriangleAlertIcon,
  UploadIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import {
  ConnectionIndicator,
  DraftLabel,
  EmptyState,
  ErrorState,
  StatusBadge,
  TagChip,
  VERIFICATION_LEVELS,
  VerificationBadge,
  type ConnectionStatus,
  type VerificationOutcome,
} from "@/components/domain";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

import { LadderSamples } from "./ladder-samples";
import { SymbolGallery, TracePlaybackSample } from "./plant-trace-samples";
import { WorkspaceLayoutSample } from "./workspace-layout-sample";

/* Wastewater reference plant I/O (ai-plc-ui §6). */
const IO = [
  {
    tag: "START_PB",
    address: "%IX0.0",
    kind: "Input",
    description: "Start push button",
    value: "0",
  },
  {
    tag: "STOP_PB",
    address: "%IX0.1",
    kind: "Input",
    description: "Stop push button (NC)",
    value: "1",
  },
  {
    tag: "ESTOP",
    address: "%IX0.2",
    kind: "Input",
    description: "Emergency stop (NC)",
    value: "1",
  },
  {
    tag: "T2_HIGH",
    address: "%IX0.6",
    kind: "Input",
    description: "Settling tank high float",
    value: "0",
  },
  {
    tag: "TURBIDITY",
    address: "%IW0",
    kind: "Input",
    description: "Turbidity probe",
    value: "412 NTU",
  },
  {
    tag: "P1_FEED",
    address: "%QX0.0",
    kind: "Output",
    description: "Feed pump",
    value: "1",
    energised: true,
  },
  { tag: "P2_DECANT", address: "%QX0.1", kind: "Output", description: "Decant pump", value: "0" },
  {
    tag: "AIR_PUMP",
    address: "%QX0.2",
    kind: "Output",
    description: "Aeration pump",
    value: "1",
    energised: true,
  },
  {
    tag: "SLUDGE_VALVE",
    address: "%QX0.3",
    kind: "Output",
    description: "Sludge drain valve",
    value: "0",
  },
] as const;

const OUTCOMES: VerificationOutcome[] = [
  "passed",
  "failed",
  "error",
  "timed_out",
  "cancelled",
  "running",
  "queued",
  "not_verified",
];

const CONNECTIONS: ConnectionStatus[] = ["connected", "connecting", "reconnecting", "offline"];

const ERRORS = {
  network: ApiError.fromNetworkError(new TypeError("Failed to fetch")),
  unavailable: new ApiError({
    code: "service_unavailable",
    message: "The run queue is not reachable. Try again in a moment.",
    status: 503,
    retryable: true,
    requestId: "0b9c2e5f8a3d4e7f9a1b2c3d4e5f6a7b",
  }),
  notFound: new ApiError({
    code: "not_found",
    message: "Project not found.",
    status: 404,
    retryable: false,
    requestId: "5e1f0a9c7b2d4c3e8f6a1b0c9d8e7f6a",
  }),
};

const RUN_LOG = [
  ["00:00.000", "Run queued (position 1)"],
  ["00:00.412", "Compiling with STruC++"],
  ["00:01.906", "Compiled: 0 errors, 1 warning (line 42: unused variable TMP)"],
  ["00:02.015", "Simulating wastewater plant, scenario normal_fill, seed 7"],
  ["00:04.330", "Fault injected: T2_HIGH stuck at 0"],
  ["00:09.871", "Assertion failed: P1 never runs while T2_HIGH is true"],
  ["00:09.872", "Run finished: failed (1 of 14 assertions)"],
];

export function Workbench() {
  return (
    <div className="flex flex-col gap-6 p-4 pb-16">
      <header className="flex flex-col gap-1">
        <h1 className="text-headline-lg">Component workbench</h1>
        <p className="max-w-3xl text-body-md text-fg-muted">
          Every primitive in its states, rendered from the design tokens. Development only; this
          route returns 404 in production. Switch the theme from the header, or compare both below.
        </p>
      </header>

      <Section title="Both themes" description="The same parts on the light and dark tokens.">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {(["light", "dark"] as const).map((theme) => (
            <div
              key={theme}
              className={cn(
                theme,
                "flex flex-col gap-3 rounded border border-border bg-canvas p-3 text-fg",
              )}
            >
              <p className="text-label-md text-fg-muted">{theme === "light" ? "Light" : "Dark"}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button>Run verification</Button>
                <Button variant="action">Confirm I/O list</Button>
                <Button variant="outline">Open program</Button>
                <Button variant="destructive">Stop run</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <VerificationBadge outcome="passed" level={3} />
                <VerificationBadge outcome="failed" level={1} />
                <StatusBadge tone="warning" label="Stale data" />
                <StatusBadge tone="action" label="Awaiting approval" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <TagChip tag="T2_HIGH" address="%IX0.6" value="0" />
                <TagChip tag="P1_FEED" address="%QX0.0" value="1" energised />
                <DraftLabel />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {CONNECTIONS.map((status) => (
                  <ConnectionIndicator key={status} status={status} subject="Live run" />
                ))}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Colour tokens" description="Neutral by default; colour only for meaning.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {[
            ["canvas", "bg-canvas"],
            ["panel", "bg-panel"],
            ["sunken", "bg-sunken"],
            ["border", "bg-border"],
            ["border-strong", "bg-border-strong"],
            ["fg", "bg-fg"],
            ["fg-muted", "bg-fg-muted"],
            ["primary", "bg-primary"],
            ["danger", "bg-danger"],
            ["warning", "bg-warning"],
            ["success", "bg-success"],
            ["action", "bg-action"],
            ["energised", "bg-energised"],
          ].map(([name, swatch]) => (
            <div key={name} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={cn("size-6 rounded-sm border border-border-strong", swatch)}
              />
              <code className="text-code-sm">{name}</code>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Typography" description="Atkinson Hyperlegible Next and Mono; 13 px body.">
        <div className="flex flex-col gap-1.5">
          <p className="text-headline-lg">Headline large: Settling tank fill and decant</p>
          <p className="text-headline-md">Headline medium: Verification report</p>
          <p className="text-title-sm">Title small: Assertions</p>
          <p className="text-body-md">
            Body: P1 never runs while T2_HIGH is true. The decant pump starts after a 30 minute
            settle.
          </p>
          <p className="text-body-sm text-fg-muted">
            Body small: checked on 14 assertions, 3 fault cases.
          </p>
          <p className="text-label-md">Label medium</p>
          <p className="text-label-sm">Label small</p>
          <code className="text-code-md">
            IF T2_HIGH THEN P1_FEED := FALSE; END_IF; (* T#30s, %IX0.6 *)
          </code>
          <code className="text-code-sm">Il1| O0 %QX0.1 SLUDGE_VALVE 0123456789</code>
        </div>
      </Section>

      <Section
        title="Buttons"
        description="One primary per view; destructive is never the default focus."
      >
        <div className="flex flex-col gap-3">
          <Row label="Variants">
            <Button>
              <PlayIcon aria-hidden="true" />
              Run verification
            </Button>
            <Button variant="action">Approve deployment</Button>
            <Button variant="outline">Compile</Button>
            <Button variant="secondary">Export .st</Button>
            <Button variant="ghost">Cancel</Button>
            <Button variant="destructive">
              <SquareIcon aria-hidden="true" />
              Stop run
            </Button>
            <Button variant="link">View trace</Button>
          </Row>
          <Row label="Sizes">
            <Button size="xs">Extra small</Button>
            <Button size="sm">Small</Button>
            <Button>Default</Button>
            <Button size="lg">Large</Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon" variant="outline" aria-label="Upload program">
                  <UploadIcon aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Upload program</TooltipContent>
            </Tooltip>
          </Row>
          <Row label="States">
            <Button disabled>Run verification</Button>
            <Button disabled>
              <span
                aria-hidden="true"
                className="size-3.5 animate-spin rounded-full border-2 border-primary-fg border-t-transparent"
              />
              Compiling
            </Button>
          </Row>
        </div>
      </Section>

      <Section title="Form controls" description="Visible labels; errors say what to fix.">
        <div className="grid max-w-3xl grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="Tag" htmlFor="wb-tag">
            <Input id="wb-tag" defaultValue="P2_DECANT" className="font-mono" />
          </Field>
          <Field label="Address" htmlFor="wb-address" error="Use IEC notation, for example %QX0.1.">
            <Input
              id="wb-address"
              defaultValue="Q0.1"
              aria-invalid
              aria-describedby="wb-address-error"
              className="font-mono"
            />
          </Field>
          <Field label="Timer preset" htmlFor="wb-preset">
            <Input id="wb-preset" defaultValue="T#30m" disabled className="font-mono" />
          </Field>
          <Field label="Plant" htmlFor="wb-plant">
            <Select defaultValue="wastewater">
              <SelectTrigger id="wb-plant" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="motor">Motor start-stop</SelectItem>
                <SelectItem value="tank">Tank fill and drain</SelectItem>
                <SelectItem value="wastewater">Wastewater treatment</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Process description" htmlFor="wb-description" className="md:col-span-2">
            <Textarea
              id="wb-description"
              defaultValue="Fill the settling tank with P1 until the high float trips. Settle for 30 minutes, then decant with P2. Aerate while filling."
            />
          </Field>
        </div>
      </Section>

      <Section title="Status and verification" description="Icon plus text in every tone.">
        <div className="flex flex-col gap-3">
          <Row label="Status">
            <StatusBadge tone="neutral" label="Idle" />
            <StatusBadge tone="danger" label="E-stop active" />
            <StatusBadge tone="warning" label="Retrying" />
            <StatusBadge tone="success" label="Compiled" />
            <StatusBadge tone="action" label="Confirm I/O list" />
            <StatusBadge tone="energised" label="Output active" />
            <StatusBadge tone="neutral" label="Compiling" busy />
          </Row>
          <Row label="Outcomes">
            {OUTCOMES.map((outcome) => (
              <VerificationBadge key={outcome} outcome={outcome} />
            ))}
          </Row>
          <Row label="Levels">
            {([1, 2, 3] as const).map((level) => (
              <VerificationBadge key={level} outcome="passed" level={level} />
            ))}
            <VerificationBadge outcome="failed" level={3} />
          </Row>
          <Row label="Badges">
            <Badge>14 assertions</Badge>
            <Badge variant="outline">v3</Badge>
            <Badge variant="danger">FAULT INJECTED</Badge>
          </Row>
          <Row label="Draft label">
            <DraftLabel />
          </Row>
          <Row label="Connection">
            {CONNECTIONS.map((status) => (
              <ConnectionIndicator key={status} status={status} subject="API" />
            ))}
          </Row>
          <p className="text-body-sm text-fg-muted">
            Levels: {Object.values(VERIFICATION_LEVELS).join(", ")} (ADR-0008, proposed).
          </p>
        </div>
      </Section>

      <Section title="Tags" description="Legend plates: tag, address, live value.">
        <div className="flex flex-wrap gap-2">
          {IO.map((io) => (
            <TagChip
              key={io.tag}
              tag={io.tag}
              address={io.address}
              value={io.value}
              energised={"energised" in io && io.energised}
            />
          ))}
          <TagChip tag="ESTOP" />
        </div>
      </Section>

      <Section
        title="Data view states"
        description="Default, loading, empty and error for one view."
      >
        <Tabs defaultValue="default">
          <TabsList>
            <TabsTrigger value="default">Default</TabsTrigger>
            <TabsTrigger value="loading">Loading</TabsTrigger>
            <TabsTrigger value="empty">Empty</TabsTrigger>
            <TabsTrigger value="error">Error</TabsTrigger>
          </TabsList>
          <div className="mt-2 rounded border border-border bg-panel">
            <TabsContent value="default">
              <IoTable />
            </TabsContent>
            <TabsContent value="loading">
              <div
                className="flex flex-col gap-2 p-3"
                aria-busy="true"
                aria-label="Loading I/O list"
              >
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="flex gap-3">
                    <Skeleton className="h-5 w-28" />
                    <Skeleton className="h-5 w-16" />
                    <Skeleton className="h-5 flex-1" />
                  </div>
                ))}
              </div>
            </TabsContent>
            <TabsContent value="empty">
              <EmptyState
                icon={CableIcon}
                title="No I/O defined yet"
                description="Confirm the I/O list from the process description to see tags and addresses here."
                action={<Button variant="action">Review I/O list</Button>}
              />
            </TabsContent>
            <TabsContent value="error">
              <div className="p-3">
                <ErrorState
                  title="Could not load the I/O list"
                  error={ERRORS.unavailable}
                  onRetry={() => toast("Retrying")}
                />
              </div>
            </TabsContent>
          </div>
        </Tabs>
      </Section>

      <Section title="Error states" description="What happened, what to do, and the request ID.">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <ErrorState
            title="Could not reach the API"
            error={ERRORS.network}
            onRetry={() => toast("Retrying")}
          />
          <ErrorState
            title="Could not start the run"
            error={ERRORS.unavailable}
            onRetry={() => toast("Retrying")}
          />
          <ErrorState
            title="Could not open the project"
            error={ERRORS.notFound}
            onRetry={() => toast("Retrying")}
          />
        </div>
      </Section>

      <Section title="Overlays" description="Dialogs, menus, tooltips and toasts.">
        <Row label="Open">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Rename program</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Rename program</DialogTitle>
                <DialogDescription>The name appears in run reports and exports.</DialogDescription>
              </DialogHeader>
              <Field label="Name" htmlFor="wb-program-name">
                <Input id="wb-program-name" defaultValue="Settle and decant v3" />
              </Field>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="ghost">Cancel</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button>Rename</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive">Stop run</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Stop this run?</AlertDialogTitle>
                <AlertDialogDescription>
                  The run ends as cancelled and produces no verdict. Completed assertions stay in
                  the log.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep running</AlertDialogCancel>
                <AlertDialogAction variant="destructive">Stop run</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                Program
                <ChevronDownIcon aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-48">
              <DropdownMenuLabel className="text-label-sm text-fg-muted">
                Settle and decant v3
              </DropdownMenuLabel>
              <DropdownMenuItem>
                <FileCode2Icon aria-hidden="true" />
                Open Structured Text
                <DropdownMenuShortcut>Ctrl+O</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem>
                <PlayIcon aria-hidden="true" />
                Run verification
                <DropdownMenuShortcut>F5</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">
                <TriangleAlertIcon aria-hidden="true" />
                Delete version
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="outline"
            onClick={() =>
              toast.success("Program compiled", { description: "0 errors, 1 warning" })
            }
          >
            Toast: success
          </Button>
          <Button
            variant="outline"
            onClick={() => toast.error("Compile failed", { description: "Line 12: expected ';'" })}
          >
            Toast: error
          </Button>
        </Row>
      </Section>

      <Section
        title="Plant symbols"
        description="Every diagram symbol in each state: shape or fill plus the state in words."
      >
        <SymbolGallery />
      </Section>

      <Section
        title="Trace and playback"
        description="Recorded stuck-switch trace: digital and analog rows, energised outputs, fault band, the dashed should-have-read line and a sample failure window, on one clock with the plant."
      >
        <TracePlaybackSample />
      </Section>

      <Section
        title="Ladder"
        description="Every element of ladder.v1, and one model with its power flow: on, off and not recorded. Arrow keys move, Enter selects, + and − zoom."
      >
        <LadderSamples />
      </Section>

      <Section
        title="Workspace layout"
        description="Program, editor with the evidence dock under it, and runs: pixel sizes from design spec §4, collapse with the pane buttons or Ctrl Shift 1, 2 and 3, sizes saved in this browser. Below 1024 px the narrow view shows instead."
      >
        <WorkspaceLayoutSample />
      </Section>

      <Section title="Run log" description="Scroll area with monospace timestamps.">
        <ScrollArea className="h-40 rounded border border-border bg-sunken">
          <ol className="p-2 font-mono text-code-md">
            {RUN_LOG.map(([time, line]) => (
              <li key={time} className="flex gap-3">
                <span className="text-fg-muted">{time}</span>
                <span>{line}</span>
              </li>
            ))}
          </ol>
        </ScrollArea>
      </Section>
    </div>
  );
}

function IoTable() {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Tag</TableHead>
          <TableHead>Address</TableHead>
          <TableHead>Direction</TableHead>
          <TableHead>Description</TableHead>
          <TableHead className="text-right">Value</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {IO.map((io) => (
          <TableRow key={io.tag}>
            <TableCell className="font-mono text-code-md font-semibold">{io.tag}</TableCell>
            <TableCell className="font-mono text-code-md">{io.address}</TableCell>
            <TableCell>{io.kind}</TableCell>
            <TableCell className="text-fg-muted">{io.description}</TableCell>
            <TableCell className="text-right font-mono text-code-md">{io.value}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const id = `wb-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t border-border pt-4">
      <div>
        <h2 id={id} className="text-headline-md">
          {title}
        </h2>
        <p className="text-body-sm text-fg-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-24 shrink-0 text-label-md text-fg-muted">{label}</span>
      {children}
    </div>
  );
}

function Field({
  label,
  htmlFor,
  error,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label htmlFor={htmlFor} className="text-label-md">
        {label}
      </Label>
      {children}
      {error ? (
        <p
          id={`${htmlFor}-error`}
          className="flex items-center gap-1 text-body-sm text-danger-text"
        >
          <TriangleAlertIcon aria-hidden="true" className="size-3.5" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
