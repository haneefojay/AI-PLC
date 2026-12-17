"use client";

import type { Diagnostic } from "@aiplc/ts-contracts";
import { useQuery } from "@tanstack/react-query";
import { CircleIcon, LoaderCircleIcon, LockIcon, WifiOffIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { usePanelRef } from "react-resizable-panels";
import { toast } from "sonner";

import { STATUS_ICONS, type StatusTone } from "@/components/domain/status-badge";
import { countDiagnostics } from "@/components/editor/diagnostics";
import { findExample, ST_EXAMPLES } from "@/components/editor/examples";
import { formatKiB } from "@/components/editor/format";
import { ProblemsList } from "@/components/editor/problems-list";
import {
  EditorSkeleton,
  StEditor,
  type CursorPosition,
  type StEditorHandle,
} from "@/components/editor/st-editor";
import { useCompile } from "@/components/editor/use-compile";
import { AppShell } from "@/components/shell/app-shell";
import { StatusBar, StatusBarButton, StatusBarItem } from "@/components/shell/status-bar";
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
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MAX_SOURCE_BYTES, sourceBytes, toolchainInfoQuery } from "@/lib/api/toolchain";
import { useMediaQuery } from "@/lib/use-media-query";
import { isTypingTarget, useHydrated } from "@/lib/use-platform";
import { cn } from "@/lib/utils";

import { statusBarCompile, toolbarBadge, type SummaryInput } from "./compile-summary";
import { CompilerPanel } from "./compiler-panel";
import { EditorToolbar, type PlaygroundView } from "./editor-toolbar";
import { ExamplesPane } from "./examples-pane";
import { readProgramFile } from "./open-file";
import { PasteDialog, PlaygroundEmpty } from "./playground-empty";
import {
  newScratchId,
  openDocument,
  usePlaygroundState,
  type ScratchFile,
} from "./playground-store";
import { ShortcutsDialog } from "./shortcuts-dialog";

/** Above this size the status bar warns that the 64 KiB compile limit is near. */
export const SIZE_WARNING_BYTES = 56 * 1024;
/** Below this viewport width the files pane starts collapsed (tablet, design spec §4). */
const WIDE_VIEWPORT = "(min-width: 1280px)";

type DockTab = "problems" | "compiler";

/**
 * `/playground` (design spec §6): the workspace's centre column on its own. Examples on the left
 * open read-only; the scratch file is edited, compiled by the real compiler, and kept in this
 * browser.
 */
export function Playground() {
  // The saved file lives in localStorage, so the page renders it only once in the browser.
  const hydrated = useHydrated();
  if (!hydrated) {
    return (
      <AppShell breadcrumb={<Breadcrumb fileName={null} />}>
        <h1 className="sr-only">Playground</h1>
        <div className="flex min-h-0 flex-1 flex-col bg-panel" aria-busy="true">
          <EditorSkeleton />
        </div>
      </AppShell>
    );
  }
  return <PlaygroundView />;
}

function Breadcrumb({ fileName }: { fileName: string | null }) {
  return (
    <>
      <span
        className={fileName ? "text-fg-muted" : "text-fg"}
        aria-current={fileName ? undefined : "page"}
      >
        Playground
      </span>
      {fileName ? (
        <>
          <span aria-hidden="true" className="text-fg-muted">
            /
          </span>
          <span aria-current="page" className="truncate font-mono text-code-md text-fg">
            {fileName}
          </span>
        </>
      ) : null}
    </>
  );
}

/** Replacing a scratch file loses work only when it has text that is not just its example's. */
export function scratchHasWork(scratch: ScratchFile | null): boolean {
  if (!scratch || scratch.source.trim() === "") return false;
  const base = scratch.baseExampleId ? findExample(scratch.baseExampleId) : undefined;
  return scratch.source !== base?.source;
}

function PlaygroundView() {
  const [state, update] = usePlaygroundState();
  const doc = openDocument(state);
  const source = doc?.source ?? "";
  const readOnly = doc?.kind === "example";
  const docKey = doc?.key ?? "";

  const compile = useCompile({ source, enabled: doc?.kind === "scratch", documentKey: docKey });
  const info = useQuery(toolchainInfoQuery);
  const compilerLabel = info.data
    ? `${info.data.compiler.name} ${info.data.compiler.version}`
    : compile.outcome
      ? `${compile.outcome.result.compiler.name} ${compile.outcome.result.compiler.version}`
      : null;

  const editorRef = useRef<StEditorHandle>(null);
  const problemsRef = useRef<HTMLDivElement>(null);
  const problemsTabRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const filesPanelRef = usePanelRef();
  const wide = useMediaQuery(WIDE_VIEWPORT);
  const [filesOpen, setFilesOpen] = useState(wide);

  const [dockTab, setDockTab] = useState<DockTab>("problems");
  const [pending, setPending] = useState<ScratchFile | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // View and cursor belong to the open document: another document starts in Edit, cursor unknown.
  const [viewState, setViewState] = useState<{ key: string; view: PlaygroundView }>({
    key: docKey,
    view: "edit",
  });
  const [cursorState, setCursorState] = useState<{ key: string; at: CursorPosition | null }>({
    key: docKey,
    at: null,
  });
  const canDiff = doc?.kind === "scratch" && doc.base !== null;
  const view = canDiff && viewState.key === docKey ? viewState.view : "edit";
  const cursor = cursorState.key === docKey ? cursorState.at : null;

  // --- Opening and replacing documents ------------------------------------------------------

  const focusEditorSoon = () => {
    requestAnimationFrame(() => editorRef.current?.focus());
  };

  const commitScratch = (next: ScratchFile) => {
    update(() => ({ open: { kind: "scratch" }, scratch: next }));
    setPending(null);
    focusEditorSoon();
  };

  const requestScratch = (next: Omit<ScratchFile, "id">) => {
    const file = { ...next, id: newScratchId() };
    if (scratchHasWork(state.scratch)) setPending(file);
    else commitScratch(file);
  };

  const openExample = (id: string) =>
    update((s) => ({ ...s, open: { kind: "example", exampleId: id } }));
  const openScratch = () => {
    update((s) => (s.scratch ? { ...s, open: { kind: "scratch" } } : s));
    focusEditorSoon();
  };
  const startBlank = () =>
    requestScratch({ fileName: "untitled.st", source: "", baseExampleId: null });
  const editCopy = () => {
    if (doc?.kind !== "example") return;
    requestScratch({
      fileName: doc.example.fileName,
      source: doc.example.source,
      baseExampleId: doc.example.id,
    });
  };
  const openFile = async (file: File) => {
    const opened = await readProgramFile(file);
    if (!opened.ok) {
      toast.error("Could not open the file", { description: opened.message });
      return;
    }
    requestScratch({ fileName: opened.fileName, source: opened.source, baseExampleId: null });
  };
  const download = () => {
    if (!doc) return;
    const url = URL.createObjectURL(new Blob([doc.source], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = doc.fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const onEdit = (value: string) =>
    update((s) => (s.scratch ? { ...s, scratch: { ...s.scratch, source: value } } : s));

  // --- Focus and shortcuts ------------------------------------------------------------------

  const focusProblems = () => {
    setDockTab("problems");
    requestAnimationFrame(() => (problemsRef.current ?? problemsTabRef.current)?.focus());
  };

  const toggleFiles = () => {
    const panel = filesPanelRef.current;
    if (!panel) return;
    if (panel.isCollapsed()) panel.expand();
    else panel.collapse();
  };

  const shortcuts = useRef({ compile: compile.compile, focusProblems, blocked: false });
  useEffect(() => {
    shortcuts.current = {
      compile: compile.compile,
      focusProblems,
      blocked: pasteOpen || shortcutsOpen || pending !== null || readOnly || !doc,
    };
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      const inEditor = event.target instanceof Element && event.target.closest(".monaco-editor");
      const mod = event.ctrlKey || event.metaKey;
      // Inside the editor, Monaco's own actions handle these keys.
      if (!inEditor && !shortcuts.current.blocked) {
        const compileKey =
          event.key === "F7" ||
          (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "b");
        if (compileKey && !isTypingTarget(event.target)) {
          event.preventDefault();
          shortcuts.current.compile();
          return;
        }
        if (mod && event.shiftKey && event.key.toLowerCase() === "m") {
          event.preventDefault();
          shortcuts.current.focusProblems();
          return;
        }
      }
      if (event.key === "?" && !mod && !event.altKey && !isTypingTarget(event.target)) {
        event.preventDefault();
        setShortcutsOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // --- Derived view state -------------------------------------------------------------------

  const bytes = sourceBytes(source);
  const summaryInput: SummaryInput = { ...compile, readOnly, compilerLabel };
  const badge = toolbarBadge(summaryInput);
  const compileStatus = statusBarCompile(summaryInput);
  const diagnostics: readonly Diagnostic[] = readOnly
    ? []
    : (compile.outcome?.result.diagnostics ?? []);
  const counts = countDiagnostics(diagnostics);
  const problemCount = counts.errors + counts.warnings + counts.infos;
  const editorStale = compile.stale || compile.compiling || compile.failure !== null;
  const CompileIcon = compileStatus.busy ? LoaderCircleIcon : STATUS_ICONS[compileStatus.tone];

  const banner = readOnly ? (
    <EditorBanner icon={<LockIcon aria-hidden="true" />}>
      Examples are read-only and are not compiled. Choose{" "}
      <strong className="font-medium">Edit a copy</strong> to change and compile this one.
    </EditorBanner>
  ) : !compile.online ? (
    <EditorBanner icon={<WifiOffIcon aria-hidden="true" />} tone="danger">
      You are offline. Keep editing: your edits are kept in this browser, and you can compile again
      once you are back online.
    </EditorBanner>
  ) : null;

  return (
    <AppShell breadcrumb={<Breadcrumb fileName={doc?.fileName ?? null} />}>
      <h1 className="sr-only">Playground</h1>
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel
          id="playground-files"
          panelRef={filesPanelRef}
          defaultSize={wide ? 264 : 0}
          minSize={200}
          maxSize={360}
          collapsible
          collapsedSize={0}
          onResize={(size) => setFilesOpen(size.inPixels > 0)}
        >
          {/* Collapsed: nothing inside may be reached by Tab or a screen reader. */}
          {filesOpen ? (
            <ExamplesPane
              examples={ST_EXAMPLES}
              scratch={state.scratch}
              current={
                state.open?.kind === "example"
                  ? state.open.exampleId
                  : state.open?.kind === "scratch"
                    ? "scratch"
                    : null
              }
              onOpenExample={openExample}
              onOpenScratch={openScratch}
            />
          ) : null}
        </ResizablePanel>
        <ResizableHandle aria-label="Resize files pane" />
        <ResizablePanel minSize="40%">
          {doc ? (
            <ResizablePanelGroup orientation="vertical">
              <ResizablePanel defaultSize="68%" minSize="30%">
                <div className="flex h-full min-h-0 flex-col">
                  <EditorToolbar
                    fileName={doc.fileName}
                    readOnly={readOnly}
                    badge={badge}
                    canDiff={canDiff}
                    view={view}
                    onViewChange={(next) => setViewState({ key: docKey, view: next })}
                    autoCompile={compile.autoCompile}
                    onAutoCompileChange={compile.setAutoCompile}
                    autoPaused={compile.autoPaused}
                    compiling={compile.compiling}
                    rateLimitSecondsLeft={compile.rateLimitSecondsLeft}
                    canCompile={compile.canCompile && !compile.compiling}
                    onCompile={compile.compile}
                    onEditCopy={editCopy}
                    filesOpen={filesOpen}
                    onToggleFiles={toggleFiles}
                    onStartBlank={startBlank}
                    onPaste={() => setPasteOpen(true)}
                    onChooseFile={() => fileInputRef.current?.click()}
                    onDownload={download}
                    onShowShortcuts={() => setShortcutsOpen(true)}
                  />
                  <StEditor
                    ref={editorRef}
                    path={docKey}
                    value={source}
                    onChange={readOnly ? undefined : onEdit}
                    mode={readOnly ? "readonly" : view}
                    diffBase={doc.kind === "scratch" ? (doc.base?.source ?? "") : ""}
                    diagnostics={diagnostics}
                    stale={editorStale}
                    onCompile={compile.compile}
                    onFocusProblems={focusProblems}
                    onCursorChange={(at) => setCursorState({ key: docKey, at })}
                    ariaLabel={`Structured Text: ${doc.fileName}${readOnly ? " (read-only)" : ""}`}
                    banner={banner}
                  />
                </div>
              </ResizablePanel>
              <ResizableHandle aria-label="Resize problems dock" />
              <ResizablePanel defaultSize="32%" minSize="12%">
                <Dock
                  tab={dockTab}
                  onTabChange={setDockTab}
                  problemCount={readOnly || !compile.outcome ? null : problemCount}
                  problemsTabRef={problemsTabRef}
                  onEscape={() => editorRef.current?.focus()}
                  problems={
                    <ProblemsList
                      outcome={compile.outcome}
                      failure={compile.failure}
                      compiling={compile.compiling}
                      elapsedMs={compile.elapsedMs}
                      stale={compile.stale}
                      empty={source.trim() === ""}
                      readOnly={readOnly}
                      online={compile.online}
                      rateLimitSecondsLeft={compile.rateLimitSecondsLeft}
                      autoCompile={compile.autoCompile}
                      compilerLabel={compilerLabel}
                      sourceBytes={bytes}
                      fileName={doc.fileName}
                      onSelectProblem={(d) =>
                        editorRef.current?.revealPosition(d.line ?? null, d.column)
                      }
                      onRetry={compile.compile}
                      listRef={problemsRef}
                    />
                  }
                />
              </ResizablePanel>
            </ResizablePanelGroup>
          ) : (
            <div className="flex h-full min-h-0 flex-col">
              <PlaygroundEmpty
                examples={ST_EXAMPLES}
                scratch={state.scratch}
                onStartBlank={startBlank}
                onPaste={() => setPasteOpen(true)}
                onChooseFile={() => fileInputRef.current?.click()}
                onDropFile={(file) => void openFile(file)}
                onOpenExample={openExample}
                onOpenScratch={openScratch}
              />
            </div>
          )}
        </ResizablePanel>
      </ResizablePanelGroup>

      <StatusBar
        start={
          <>
            {compile.online ? (
              <StatusBarItem>
                <CircleIcon aria-hidden="true" />
                Online
              </StatusBarItem>
            ) : (
              <StatusBarItem tone="danger">
                <WifiOffIcon aria-hidden="true" />
                Offline · edits kept in this browser
              </StatusBarItem>
            )}
            <StatusBarItem
              tone={doc ? barTone(compileStatus.tone) : "neutral"}
              data-testid="status-compile"
            >
              <CompileIcon
                aria-hidden="true"
                className={cn(compileStatus.busy && "animate-spin")}
              />
              {doc ? compileStatus.label : "Not compiled"}
            </StatusBarItem>
            {doc && cursor ? (
              <StatusBarItem>
                Ln {cursor.line}, Col {cursor.column}
              </StatusBarItem>
            ) : null}
          </>
        }
        end={
          <>
            {doc ? (
              <>
                <StatusBarItem className="border-r-0 border-l">Structured Text</StatusBarItem>
                <StatusBarItem
                  className="border-r-0 border-l"
                  tone={
                    bytes > MAX_SOURCE_BYTES
                      ? "danger"
                      : bytes > SIZE_WARNING_BYTES
                        ? "warning"
                        : "neutral"
                  }
                >
                  UTF-8 · {formatKiB(bytes)} of 64 KiB
                </StatusBarItem>
              </>
            ) : null}
            <StatusBarButton
              onClick={() => {
                setDockTab("compiler");
              }}
              disabled={!doc}
              aria-label={`${compilerLabel ?? "Compiler"}: show compiler details`}
            >
              {compilerLabel ?? "Compiler"}
            </StatusBarButton>
          </>
        }
      />

      <input
        ref={fileInputRef}
        type="file"
        accept=".st,.txt,text/plain"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void openFile(file);
        }}
      />
      <PasteDialog
        open={pasteOpen}
        onOpenChange={setPasteOpen}
        onSubmit={(text) => {
          setPasteOpen(false);
          requestScratch({ fileName: "pasted.st", source: text, baseExampleId: null });
        }}
      />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <ReplaceDialog
        current={state.scratch}
        next={pending}
        onCancel={() => setPending(null)}
        onConfirm={() => pending && commitScratch(pending)}
      />
    </AppShell>
  );
}

/** The status bar has three tones; a success result reads as plain text there. */
function barTone(tone: StatusTone): "neutral" | "danger" | "warning" {
  return tone === "danger" || tone === "warning" ? tone : "neutral";
}

function EditorBanner({
  icon,
  tone = "neutral",
  children,
}: {
  icon: ReactNode;
  tone?: "neutral" | "danger";
  children: ReactNode;
}) {
  return (
    <p
      className={cn(
        "flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-body-sm [&_svg]:size-3.5 [&_svg]:shrink-0",
        tone === "danger"
          ? "border-danger-border bg-danger-surface text-danger-text"
          : "border-border bg-sunken text-fg",
      )}
    >
      {icon}
      <span>{children}</span>
    </p>
  );
}

function Dock({
  tab,
  onTabChange,
  problemCount,
  problemsTabRef,
  onEscape,
  problems,
}: {
  tab: DockTab;
  onTabChange: (tab: DockTab) => void;
  problemCount: number | null;
  problemsTabRef: Ref<HTMLButtonElement>;
  onEscape: () => void;
  problems: ReactNode;
}) {
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => onTabChange(value as DockTab)}
      className="flex h-full min-h-0 flex-col gap-0 bg-panel"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          onEscape();
        }
      }}
    >
      <div className="flex h-8 shrink-0 items-end border-b border-border px-2">
        <TabsList variant="line" aria-label="Dock" className="h-8 border-b-0">
          <TabsTrigger
            value="problems"
            ref={problemsTabRef}
            aria-label={problemCount !== null ? `Problems, ${problemCount}` : undefined}
          >
            Problems
            {problemCount !== null ? <Badge variant="neutral">{problemCount}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="compiler">Compiler</TabsTrigger>
        </TabsList>
      </div>
      {/* Problems stays mounted so its live region keeps announcing results. */}
      <TabsContent
        value="problems"
        forceMount
        className="min-h-0 overflow-auto data-[state=inactive]:hidden"
      >
        {problems}
      </TabsContent>
      <TabsContent value="compiler" className="min-h-0 overflow-auto">
        <CompilerPanel />
      </TabsContent>
    </Tabs>
  );
}

function ReplaceDialog({
  current,
  next,
  onCancel,
  onConfirm,
}: {
  current: ScratchFile | null;
  next: ScratchFile | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={next !== null} onOpenChange={(open) => (open ? undefined : onCancel())}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Replace your scratch file?</AlertDialogTitle>
          <AlertDialogDescription>
            <span className="font-mono">{current?.fileName}</span> has changes that are kept only in
            this browser. Opening <span className="font-mono">{next?.fileName}</span> replaces them,
            and this cannot be undone. Download the file first to keep a copy.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep my file</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            Replace
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
