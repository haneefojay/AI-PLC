"use client";

import dynamic from "next/dynamic";
import type { PlantDetail, Trace } from "@aiplc/ts-contracts";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeftIcon,
  CircleCheckIcon,
  OctagonXIcon,
  PauseIcon,
  PlayIcon,
  TriangleAlertIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { use, useCallback, useMemo, type ReactNode } from "react";

import { ErrorState } from "@/components/domain/error-state";
import { EnlargePlant } from "@/components/plant/enlarge-plant";
import { activeFaultIds, plantModel, type PlantModel } from "@/components/plant/plant-model";
import { PlantView } from "@/components/plant/plant-view";
import { StatusBarItem } from "@/components/shell/status-bar";
import { AppShell } from "@/components/shell/app-shell";
import { PlaybackControls } from "@/components/trace/playback-controls";
import { formatSeconds, signalContext } from "@/components/trace/trace-math";
import { TraceStore, useTraceSnapshot } from "@/components/trace/trace-store";
const TraceViewer = dynamic(
  () => import("@/components/trace/trace-viewer").then((m) => m.TraceViewer),
  { loading: () => <p role="status">Loading chart…</p> },
);
import { usePlayback, type Playback } from "@/components/trace/use-playback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isApiError } from "@/lib/api/errors";
import { plantQuery, referenceTraceQuery } from "@/lib/api/plants";
import { useMediaQuery } from "@/lib/use-media-query";
import { useOnlineStatus } from "@/lib/use-online-status";
import { cn } from "@/lib/utils";

import { shortHash, tallyResults } from "./format";
import { AssertionsTab, IoMapTable, ScenariosTab } from "./plant-tabs";
import { PlantsStatusBar } from "./plants-status-bar";

const NARROW = "(max-width: 1360px)";

/** The route's entry: unwraps the `[id]` parameter inside the page's Suspense boundary. */
export function PlantDetailRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <PlantDetailScreen plantId={id} />;
}

/**
 * `/plants/[id]?scenario=` (design spec §11.3): the plant, its golden program's recorded run
 * played back with the plant and the trace in step, and the I/O map, scenarios and assertions.
 */
export function PlantDetailScreen({ plantId }: { plantId: string }) {
  const query = useQuery(plantQuery(plantId));
  const searchParams = useSearchParams();
  const requested = searchParams.get("scenario");

  if (query.isPending) return <DetailLoading plantId={plantId} />;
  if (query.isError && !query.data) {
    const notFound = isApiError(query.error) && query.error.status === 404;
    return (
      <Frame breadcrumb={<Crumb name={plantId} mono />}>
        <div className="p-6">
          <ErrorState
            title={notFound ? `No plant called “${plantId}”` : "Could not load the plant"}
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
          {notFound ? (
            <Button asChild variant="outline" size="sm" className="mt-3">
              <Link href="/plants">
                <ChevronLeftIcon aria-hidden="true" />
                All plants
              </Link>
            </Button>
          ) : null}
        </div>
      </Frame>
    );
  }

  const scenarios = query.data.definition.scenarios;
  const scenario = requested ?? scenarios[0]?.id ?? "";
  // A new scenario remounts playback, so the cursor starts at 0 for each trace.
  return <PlantDetailLoaded key={scenario} detail={query.data} scenario={scenario} />;
}

function PlantDetailLoaded({ detail, scenario }: { detail: PlantDetail; scenario: string }) {
  const def = detail.definition;
  const plant = useMemo(() => plantModel(def), [def]);
  const context = useMemo(() => signalContext(def.io, def.components), [def]);
  const known = def.scenarios.some((s) => s.id === scenario);
  const traceQuery = useQuery({
    ...referenceTraceQuery(def.id, detail.version, scenario),
    enabled: known,
  });
  const trace = traceQuery.data;
  const store = useMemo(() => (trace ? TraceStore.fromTrace(trace) : TraceStore.empty()), [trace]);
  const snapshot = useTraceSnapshot(store);
  const playback = usePlayback(snapshot);
  const narrow = useMediaQuery(NARROW);
  const online = useOnlineStatus();

  const router = useRouter();
  const pathname = usePathname();
  const selectScenario = useCallback(
    (id: string) =>
      router.replace(`${pathname}?scenario=${encodeURIComponent(id)}`, { scroll: false }),
    [pathname, router],
  );

  const faultsNow = activeFaultIds(snapshot.events, playback.cursorMs).length;
  const seconds = formatSeconds(playback.cursorMs);

  let traceArea: ReactNode;
  if (!known) {
    traceArea = (
      <div className="flex-1 p-4" role="alert">
        <ScenarioNotFound scenario={scenario} plant={plant} onPick={selectScenario} />
      </div>
    );
  } else if (traceQuery.isPending) {
    traceArea = <TraceSkeleton />;
  } else if (traceQuery.isError) {
    traceArea = (
      <div className="flex-1 p-4">
        <ErrorState
          title={`Could not load the trace for ${scenario}`}
          error={traceQuery.error}
          onRetry={() => void traceQuery.refetch()}
          retrying={traceQuery.isFetching}
        />
        <p className="mt-2 max-w-xl text-body-sm text-fg-muted">
          The plant definition below is loaded; playback needs the trace.
        </p>
      </div>
    );
  } else {
    traceArea = (
      <TraceViewer snapshot={snapshot} playback={playback} context={context} className="flex-1" />
    );
  }

  return (
    <Frame
      breadcrumb={<Crumb name={def.name} />}
      statusBar={
        <PlantsStatusBar
          start={
            trace ? (
              <StatusBarItem className="text-fg" data-testid="status-playback">
                {playback.playing ? (
                  <>
                    <PlayIcon aria-hidden="true" /> Playing {playback.speed}×
                  </>
                ) : (
                  <>
                    <PauseIcon aria-hidden="true" /> Paused
                  </>
                )}{" "}
                · <span className="font-mono">{scenario}</span> · {seconds} s
              </StatusBarItem>
            ) : null
          }
          end={
            <>
              <StatusBarItem className="border-r-0 border-l font-mono" title={detail.version}>
                {def.id} {shortHash(detail.version)}
              </StatusBarItem>
              {trace ? (
                <>
                  <StatusBarItem className="border-r-0 border-l font-mono">
                    {trace.provenance.compiler.name} {trace.provenance.compiler.version}
                  </StatusBarItem>
                  <StatusBarItem className="border-r-0 border-l font-mono">
                    OpenPLC {trace.provenance.runtime.version}
                  </StatusBarItem>
                </>
              ) : null}
            </>
          }
        />
      }
    >
      <PlantHeader detail={detail} trace={trace} />
      {!online ? (
        <div
          role="status"
          className="flex shrink-0 items-center gap-2 border-y border-warning-border bg-warning-surface px-4 py-1.5 text-body-sm text-warning-text"
        >
          <TriangleAlertIcon aria-hidden="true" className="size-3.5" />
          <span>
            Offline. The plant
            {trace ? (
              <>
                {" "}
                and the <span className="font-mono">{scenario}</span> trace are kept in this browser
                and still play
              </>
            ) : (
              " is kept in this browser"
            )}
            . Other scenarios need the API.
          </span>
        </div>
      ) : null}
      <PlaybackControls
        playback={playback}
        snapshot={snapshot}
        leading={
          <ScenarioPicker plant={plant} value={scenario} onChange={selectScenario} known={known} />
        }
        trailing={trace ? <GoldenResult trace={trace} narrow={narrow} /> : null}
      />
      <div
        className="flex shrink-0 items-stretch border-t border-border"
        style={{ height: narrow ? 380 : 400 }}
      >
        <section
          aria-label="Plant"
          className="flex shrink-0 flex-col border-r border-border bg-panel"
          style={{ width: narrow ? 440 : 520 }}
        >
          <header className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-2 text-body-sm">
            <h2 className="text-title-sm">Plant</h2>
            {trace ? <span className="text-fg-muted">at {seconds} s</span> : null}
            {faultsNow ? (
              <Badge variant="warning">
                <TriangleAlertIcon aria-hidden="true" />
                {faultsNow} {faultsNow === 1 ? "fault" : "faults"} injected
              </Badge>
            ) : null}
            {trace ? (
              <div className="ml-auto">
                <EnlargePlant
                  plant={plant}
                  snapshot={snapshot}
                  cursorMs={playback.cursorMs}
                  faults={faultsNow}
                />
              </div>
            ) : null}
          </header>
          <div className="min-h-0 flex-1 p-1.5">
            {trace ? (
              <PlantView plant={plant} snapshot={snapshot} cursorMs={playback.cursorMs} />
            ) : known && traceQuery.isPending ? (
              <Skeleton className="size-full" />
            ) : (
              <p className="p-2 text-body-sm text-fg-muted">
                The plant is drawn from the trace&apos;s values, so it appears once a trace loads.
              </p>
            )}
          </div>
        </section>
        <div className="flex min-w-0 flex-1 flex-col">{traceArea}</div>
      </div>
      <DetailTabs
        plant={plant}
        detail={detail}
        snapshot={snapshot}
        playback={playback}
        scenario={scenario}
        onPlay={selectScenario}
      />
    </Frame>
  );
}

function DetailTabs({
  plant,
  detail,
  snapshot,
  playback,
  scenario,
  onPlay,
}: {
  plant: PlantModel;
  detail: PlantDetail;
  snapshot: ReturnType<typeof useTraceSnapshot>;
  playback: Playback;
  scenario: string;
  onPlay: (id: string) => void;
}) {
  const def = detail.definition;
  const failed = snapshot.assertions.filter((a) => a.status === "failed").length;
  const count = (n: number, danger = false) => (
    <span
      className={cn(
        "rounded-xs bg-sunken px-1 font-mono text-code-sm text-fg-muted",
        danger && "bg-danger-surface text-danger-text",
      )}
    >
      {n}
    </span>
  );
  return (
    <Tabs defaultValue="io" className="min-h-0 flex-1 gap-0 border-t border-border bg-panel">
      <TabsList variant="line" aria-label="Plant details" className="w-full justify-start px-2">
        <TabsTrigger value="io" className="flex-none">
          I/O map {count(def.io.length)}
        </TabsTrigger>
        <TabsTrigger value="scenarios" className="flex-none">
          Scenarios and faults {count(def.scenarios.length)}
        </TabsTrigger>
        <TabsTrigger value="assertions" className="flex-none">
          Assertions {count(def.assertions.length + detail.safety_rules.length, failed > 0)}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="io" className="min-h-0 overflow-auto">
        <IoMapTable plant={plant} snapshot={snapshot} cursorIndex={playback.cursorIndex} />
      </TabsContent>
      <TabsContent value="scenarios" className="min-h-0 overflow-auto">
        <ScenariosTab plant={plant} scenario={scenario} onPlay={onPlay} />
      </TabsContent>
      <TabsContent value="assertions" className="min-h-0 overflow-auto">
        <AssertionsTab
          plant={plant}
          safetyRules={detail.safety_rules}
          snapshot={snapshot}
          scenario={scenario}
        />
      </TabsContent>
    </Tabs>
  );
}

function Frame({
  breadcrumb,
  statusBar,
  children,
}: {
  breadcrumb: ReactNode;
  statusBar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <AppShell breadcrumb={breadcrumb} statusBar={statusBar ?? <PlantsStatusBar />}>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
    </AppShell>
  );
}

function Crumb({ name, mono = false }: { name: string; mono?: boolean }) {
  return (
    <>
      <Link href="/plants" className="text-fg-muted hover:text-fg hover:underline">
        Plants
      </Link>
      <span aria-hidden="true" className="text-fg-muted">
        /
      </span>
      <span
        aria-current="page"
        className={cn("truncate text-fg", mono && "font-mono text-code-md")}
      >
        {name}
      </span>
    </>
  );
}

function PlantHeader({ detail, trace }: { detail: PlantDetail; trace?: Trace }) {
  const def = detail.definition;
  const pv = trace?.provenance;
  return (
    <div className="flex shrink-0 items-start gap-4 bg-panel px-4 pt-3 pb-2.5">
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex items-center gap-2">
          <h1 className="text-headline-md">{def.name}</h1>
          <span className="font-mono text-code-sm text-fg-muted">{def.id}</span>
          <Badge
            variant="outline"
            className="font-mono font-normal"
            title={`Version ${detail.version}`}
          >
            {shortHash(detail.version)}
          </Badge>
        </div>
        <p className="line-clamp-2 max-w-245 text-body-sm text-fg-muted">{def.description}</p>
      </div>
      {pv ? (
        <dl
          data-part="provenance"
          className="ml-auto grid shrink-0 grid-cols-[auto_auto] gap-x-2 text-body-sm"
        >
          <dt className="text-fg-muted">Golden program</dt>
          <dd className="font-mono text-code-sm" title={pv.program_sha256}>
            {shortHash(pv.program_sha256)}
          </dd>
          <dt className="text-fg-muted">Recorded on</dt>
          <dd className="font-mono text-code-sm">
            {pv.compiler.name} {pv.compiler.version} · OpenPLC {pv.runtime.version} · simulator{" "}
            {pv.simulator_version}
          </dd>
        </dl>
      ) : null}
    </div>
  );
}

function ScenarioPicker({
  plant,
  value,
  onChange,
  known,
}: {
  plant: PlantModel;
  value: string;
  onChange: (id: string) => void;
  known: boolean;
}) {
  return (
    <>
      {/* At ≤ 1360 px the word and the trigger's duration go, so the bar fits (§11.7). */}
      <span className="text-body-sm text-fg-muted max-[1360px]:sr-only">Scenario</span>
      <Select value={known ? value : undefined} onValueChange={onChange}>
        <SelectTrigger size="sm" aria-label="Scenario" className="font-mono">
          <SelectValue placeholder="Pick a scenario" />
        </SelectTrigger>
        <SelectContent>
          {plant.spec.scenarios.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              {s.faults.length ? (
                <TriangleAlertIcon aria-label="Fault case" className="text-warning-text" />
              ) : null}
              <span className="font-mono">{s.id}</span>
              <span className="text-fg-muted max-[1360px]:in-data-[slot=select-trigger]:hidden">
                {s.duration_s.toFixed(0)} s
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}

/**
 * The golden program's recorded result and the rule tally in words. Rules with no checks are
 * counted as "not triggered", never as passed. At ≤ 1360 px the tally moves into the tooltip.
 */
function GoldenResult({ trace, narrow }: { trace: Trace; narrow: boolean }) {
  const passed = trace.outcome === "passed";
  const tally = tallyResults(trace.assertions);
  const label = `Golden ${passed ? "passed" : "failed"}`;
  const badge = (
    <Badge
      variant={passed ? "success" : "danger"}
      data-testid="golden-result"
      tabIndex={narrow ? 0 : undefined}
      aria-label={narrow ? `${label}: ${tally.words}` : undefined}
      className="min-h-6"
    >
      {passed ? <CircleCheckIcon aria-hidden="true" /> : <OctagonXIcon aria-hidden="true" />}
      {label}
    </Badge>
  );
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <Tooltip>
        <TooltipTrigger asChild>{badge}</TooltipTrigger>
        <TooltipContent>The golden program&apos;s recorded run: {tally.words}</TooltipContent>
      </Tooltip>
      {!narrow ? (
        <span className="text-body-sm" data-testid="golden-tally">
          {tally.words}
        </span>
      ) : null}
    </span>
  );
}

function ScenarioNotFound({
  scenario,
  plant,
  onPick,
}: {
  scenario: string;
  plant: PlantModel;
  onPick: (id: string) => void;
}) {
  return (
    <div className="flex max-w-xl flex-col items-start gap-2 rounded border border-danger-border bg-danger-surface p-3">
      <p className="flex items-center gap-1.5 text-title-sm text-danger-text">
        <OctagonXIcon aria-hidden="true" className="size-4" />
        No scenario called <span className="font-mono">{scenario}</span>
      </p>
      <p className="text-body-md">
        {plant.spec.name} has these scenarios. Pick one to play its golden trace.
      </p>
      <ul className="flex flex-wrap gap-1.5">
        {plant.spec.scenarios.map((s) => (
          <li key={s.id}>
            <Button variant="outline" size="xs" className="font-mono" onClick={() => onPick(s.id)}>
              {s.id}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TraceSkeleton() {
  return (
    <div
      className="flex flex-1 flex-col gap-1.5 bg-panel p-2"
      aria-busy="true"
      aria-label="Loading the trace"
    >
      {Array.from({ length: 10 }, (_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  );
}

function DetailLoading({ plantId }: { plantId: string }) {
  return (
    <Frame breadcrumb={<Crumb name={plantId} mono />}>
      <div aria-busy="true" aria-label="Loading the plant" className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-col gap-1.5 bg-panel px-4 pt-3 pb-2.5">
          <Skeleton className="h-4.5 w-64" />
          <Skeleton className="h-3 w-160" />
        </div>
        <div className="flex h-10 shrink-0 items-center border-t border-border bg-panel px-3">
          <Skeleton className="h-3 w-225" />
        </div>
        <div className="flex h-100 shrink-0 border-t border-border">
          <div className="w-105 border-r border-border bg-panel p-3">
            <Skeleton className="size-full" />
          </div>
          <TraceSkeleton />
        </div>
      </div>
    </Frame>
  );
}
