"use client";

import type { Diagnostic } from "@aiplc/ts-contracts";
import { DiffEditor, Editor, type DiffOnMount, type OnMount } from "@monaco-editor/react";
import { ChevronDownIcon, ChevronUpIcon, Columns2Icon, RowsIcon } from "lucide-react";
import type * as Monaco from "monaco-editor/editor/editor.api.js";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";

import { ErrorState } from "@/components/domain/error-state";
import { useTheme } from "@/components/theme/use-theme";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useElementWidth } from "@/lib/use-element-width";
import { usePrefersReducedMotion } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

import {
  addressDecorations,
  diagnosticDecorations,
  findIdentifierRanges,
  highlightDecorations,
  rungDecorations,
  selectionDecorations,
} from "./decorations";
import { findAddressRanges, isUnlocated, toMarkers } from "./diagnostics";
import { loadMonaco } from "./monaco/load-monaco";
import type { MonacoApi } from "./register-st";
import { ST_LANGUAGE_ID } from "./st-language";
import { buildStTheme, readThemeTokens, ST_THEME_DARK, ST_THEME_LIGHT } from "./st-theme";

import "./st-editor.css";

export type StEditorMode = "edit" | "readonly" | "diff";

/** The width from which the diff may be shown side by side (design spec §5.3). */
export const SIDE_BY_SIDE_MIN_WIDTH = 900;

const MARKER_OWNER = "strucpp";

export interface CursorPosition {
  line: number;
  column: number;
}

export interface StEditorHandle {
  /** Move the caret to a diagnostic's location; `null` line means the end-of-file row. */
  revealPosition(line: number | null, column?: number | null): void;
  focus(): void;
}

export interface StEditorProps {
  value: string;
  onChange?: (value: string) => void;
  mode?: StEditorMode;
  /** The latest compile result's diagnostics, exactly as the compiler reported them. */
  diagnostics?: readonly Diagnostic[];
  /** The text the diff compares against (diff mode). */
  diffBase?: string;
  /** Lines related to a selected failure (F4). */
  highlight?: readonly number[];
  /** First and last line of the rung selected in the ladder view; brought into view. */
  rungLines?: readonly [number, number] | null;
  /** An identifier whose every occurrence is marked. */
  selection?: string | null;
  /** The diagnostics are from an earlier version of the text: show them dimmed. */
  stale?: boolean;
  /** Ctrl/⌘ B and F7. Not offered in read-only or diff mode. */
  onCompile?: () => void;
  /** Ctrl Shift M: move focus to the problems list. */
  onFocusProblems?: () => void;
  /** Ctrl Shift Enter: run (workspace, design spec §13.12). */
  onRun?: () => void;
  /** Ctrl . : stop the active run. */
  onStop?: () => void;
  /** Ctrl S: save a version. */
  onSaveVersion?: () => void;
  onCursorChange?: (position: CursorPosition) => void;
  /** Accessible name of the code area, e.g. "Structured Text: tank_fill.st". */
  ariaLabel: string;
  /**
   * A stable id for the document (e.g. "scratch/tank_fill.st"). Each path keeps its own model,
   * so undo history and markers never leak between documents.
   */
  path?: string;
  /** Shown above the code: read-only or offline banners. */
  banner?: ReactNode;
  className?: string;
  ref?: Ref<StEditorHandle>;
}

type CodeEditor = Monaco.editor.IStandaloneCodeEditor;
type DiffCodeEditor = Monaco.editor.IStandaloneDiffEditor;

/**
 * The Structured Text editor (design spec §5.3), shared by the playground (F1) and the project
 * workspace (F4 on). Monaco is loaded from the app bundle on first use; diagnostics come only
 * from the compiler and are drawn as markers, line tints and end-of-line messages, unchanged.
 */
export function StEditor({
  value,
  onChange,
  mode = "edit",
  diagnostics = [],
  diffBase = "",
  highlight = [],
  rungLines = null,
  selection = null,
  stale = false,
  onCompile,
  onFocusProblems,
  onRun,
  onStop,
  onSaveVersion,
  onCursorChange,
  ariaLabel,
  path,
  banner,
  className,
  ref,
}: StEditorProps) {
  const [monaco, setMonaco] = useState<MonacoApi | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [codeEditor, setEditor] = useState<CodeEditor | null>(null);
  const [diffCodeEditor, setDiffEditor] = useState<DiffCodeEditor | null>(null);
  /** Bumped when the page is left: Next keeps it, hidden, and shows it again on return, but
   * @monaco-editor/react has disposed its editor by then and would reuse it. A new key mounts a
   * new one. */
  const [visit, setVisit] = useState(0);
  useLayoutEffect(
    () => () => {
      setEditor(null);
      setDiffEditor(null);
      setVisit((n) => n + 1);
    },
    [],
  );
  /** Bumped when the editor switches model (another `path`), so decorations are reapplied. */
  const [modelVersion, setModelVersion] = useState(0);
  const { resolvedTheme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const themeName = resolvedTheme === "dark" ? ST_THEME_DARK : ST_THEME_LIGHT;

  useEffect(() => {
    let active = true;
    loadMonaco().then(
      (instance) => {
        if (active) setMonaco(instance);
      },
      (error: unknown) => {
        if (active) setLoadError(error);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  // Build the theme from the live CSS tokens whenever the app theme changes.
  useEffect(() => {
    if (!monaco) return;
    const tokens = readThemeTokens();
    if (!tokens) return;
    monaco.editor.defineTheme(themeName, buildStTheme(tokens, resolvedTheme === "dark"));
    monaco.editor.setTheme(themeName);
  }, [monaco, themeName, resolvedTheme]);

  // Callbacks change identity every render; the editor actions read them through refs.
  const callbacks = useRef({
    onCompile,
    onFocusProblems,
    onCursorChange,
    onRun,
    onStop,
    onSaveVersion,
  });
  useEffect(() => {
    callbacks.current = {
      onCompile,
      onFocusProblems,
      onCursorChange,
      onRun,
      onStop,
      onSaveVersion,
    };
  });

  const handleMount = useCallback<OnMount>((instance, api) => {
    setEditor(instance);
    instance.onDidChangeModel(() => setModelVersion((n) => n + 1));
    instance.addAction({
      id: "zoralogic.compile",
      label: "Compile",
      keybindings: [api.KeyMod.CtrlCmd | api.KeyCode.KeyB, api.KeyCode.F7],
      precondition: "!editorReadonly",
      run: () => callbacks.current.onCompile?.(),
    });
    instance.addAction({
      id: "zoralogic.focusProblems",
      label: "Focus the problems list",
      keybindings: [api.KeyMod.CtrlCmd | api.KeyMod.Shift | api.KeyCode.KeyM],
      run: () => callbacks.current.onFocusProblems?.(),
    });
    // Workspace keys (design spec §13.12). Each does nothing where the page offers no handler.
    instance.addAction({
      id: "zoralogic.run",
      label: "Run",
      // Replaces Monaco's "insert line above"; Ctrl Enter stays free for F5's composer.
      keybindings: [api.KeyMod.CtrlCmd | api.KeyMod.Shift | api.KeyCode.Enter],
      run: (ed) => {
        // Without a run handler (the playground) the key keeps Monaco's own meaning.
        if (callbacks.current.onRun) callbacks.current.onRun();
        else ed.trigger("keyboard", "editor.action.insertLineBefore", null);
      },
    });
    instance.addAction({
      id: "zoralogic.stop",
      label: "Stop run",
      // Replaces the quick fix, which the ST editor does not use.
      keybindings: [api.KeyMod.CtrlCmd | api.KeyCode.Period],
      run: (ed) => {
        if (callbacks.current.onStop) callbacks.current.onStop();
        else ed.trigger("keyboard", "editor.action.quickFix", null);
      },
    });
    instance.addAction({
      id: "zoralogic.saveVersion",
      label: "Save version",
      keybindings: [api.KeyMod.CtrlCmd | api.KeyCode.KeyS],
      run: () => callbacks.current.onSaveVersion?.(),
    });
    instance.onDidChangeCursorPosition((event) => {
      callbacks.current.onCursorChange?.({
        line: event.position.lineNumber,
        column: event.position.column,
      });
    });
  }, []);

  const handleDiffMount = useCallback<DiffOnMount>((instance) => {
    setDiffEditor(instance);
  }, []);

  // Each mode mounts its own Monaco instance; the other one is disposed and must not be used.
  const editor = mode === "diff" ? null : codeEditor;
  const diffEditor = mode === "diff" ? diffCodeEditor : null;

  useEditorDecorations({
    monaco,
    editor,
    modelVersion,
    value,
    diagnostics,
    highlight,
    selection,
    rungFrom: rungLines?.[0] ?? null,
    rungTo: rungLines?.[1] ?? null,
  });

  /** A position asked for before Monaco was ready: shown as soon as it is. */
  const pendingReveal = useRef<{ line: number | null; column?: number | null } | null>(null);
  const revealPosition = useCallback(
    (line: number | null, column?: number | null) => {
      // In diff mode the problem is revealed in the modified (current) side.
      const target = editor ?? diffEditor?.getModifiedEditor();
      const model = target?.getModel();
      if (!target || !model) {
        pendingReveal.current = { line, column };
        return;
      }
      pendingReveal.current = null;
      const lineNumber =
        line === null ? model.getLineCount() : Math.min(line, model.getLineCount());
      const columnNumber =
        line === null ? model.getLineMaxColumn(lineNumber) : Math.max(1, column ?? 1);
      target.setPosition({ lineNumber, column: columnNumber });
      target.revealLineInCenterIfOutsideViewport(lineNumber);
      target.focus();
    },
    [editor, diffEditor],
  );
  useEffect(() => {
    const pending = pendingReveal.current;
    if (pending) revealPosition(pending.line, pending.column);
  }, [revealPosition, modelVersion]);

  useImperativeHandle(
    ref,
    () => ({
      revealPosition,
      focus() {
        (editor ?? diffEditor?.getModifiedEditor())?.focus();
      },
    }),
    [editor, diffEditor, revealPosition],
  );

  const options = useMemo<Monaco.editor.IStandaloneEditorConstructionOptions>(
    () => ({
      ariaLabel,
      readOnly: mode !== "edit",
      domReadOnly: mode !== "edit",
      readOnlyMessage: { value: "This program is read-only." },
      fontFamily: "var(--font-mono)",
      fontSize: 12.5,
      lineHeight: 19,
      fontLigatures: false,
      tabSize: 2,
      insertSpaces: true,
      glyphMargin: true,
      lineNumbersMinChars: 3,
      lineDecorationsWidth: 10,
      folding: true,
      showFoldingControls: "mouseover",
      minimap: { enabled: false },
      overviewRulerLanes: 2,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      scrollbar: { verticalScrollbarSize: 12, horizontalScrollbarSize: 12, useShadows: false },
      scrollBeyondLastLine: false,
      renderLineHighlight: "line",
      renderValidationDecorations: "on",
      bracketPairColorization: { enabled: false },
      guides: { bracketPairs: false, indentation: true },
      quickSuggestions: false,
      wordBasedSuggestions: "off",
      suggestOnTriggerCharacters: false,
      snippetSuggestions: "top",
      stickyScroll: { enabled: false },
      fixedOverflowWidgets: true,
      automaticLayout: true,
      accessibilitySupport: "auto",
      cursorBlinking: reducedMotion ? "solid" : "blink",
      cursorSmoothCaretAnimation: "off",
      smoothScrolling: false,
      contextmenu: true,
      padding: { top: 6, bottom: 6 },
    }),
    [ariaLabel, mode, reducedMotion],
  );

  const [sideBySideChosen, setSideBySideChosen] = useState(false);
  const sideBySide = sideBySideChosen && width >= SIDE_BY_SIDE_MIN_WIDTH;

  let body: ReactNode;
  if (loadError) {
    body = (
      <div className="p-3">
        <ErrorState
          title="The editor could not load"
          error={loadError}
          onRetry={() => {
            setLoadError(null);
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  } else if (!monaco) {
    body = <EditorSkeleton />;
  } else if (mode === "diff") {
    body = (
      <DiffView
        key={visit}
        base={diffBase}
        value={value}
        themeName={themeName}
        options={options}
        sideBySide={sideBySide}
        canSideBySide={width >= SIDE_BY_SIDE_MIN_WIDTH}
        onSideBySideChange={setSideBySideChosen}
        diffEditor={diffEditor}
        onMount={handleDiffMount}
        ariaLabel={ariaLabel}
      />
    );
  } else {
    body = (
      <Editor
        key={visit}
        value={value}
        path={path}
        language={ST_LANGUAGE_ID}
        theme={themeName}
        options={options}
        onChange={(next) => onChange?.(next ?? "")}
        onMount={handleMount}
        loading={<EditorSkeleton />}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      data-slot="st-editor"
      data-mode={mode}
      data-stale={stale ? "true" : "false"}
      className={cn("st-editor flex min-h-0 flex-1 flex-col bg-panel", className)}
    >
      {banner}
      <div className="relative min-h-0 flex-1">{body}</div>
    </div>
  );
}

/** Markers, end-of-file rows and the address, related-line and identifier decorations. */
function useEditorDecorations({
  monaco,
  editor,
  modelVersion,
  value,
  diagnostics,
  highlight,
  selection,
  rungFrom,
  rungTo,
}: {
  monaco: MonacoApi | null;
  editor: CodeEditor | null;
  modelVersion: number;
  value: string;
  diagnostics: readonly Diagnostic[];
  highlight: readonly number[];
  selection: string | null;
  rungFrom: number | null;
  rungTo: number | null;
}) {
  const diagnosticCollection = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const addressCollection = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const extraCollection = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const rungCollection = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const eofZones = useRef<string[]>([]);

  useEffect(() => {
    if (!editor) return;
    diagnosticCollection.current = editor.createDecorationsCollection();
    addressCollection.current = editor.createDecorationsCollection();
    extraCollection.current = editor.createDecorationsCollection();
    rungCollection.current = editor.createDecorationsCollection();
    return () => {
      diagnosticCollection.current = null;
      addressCollection.current = null;
      extraCollection.current = null;
      rungCollection.current = null;
      eofZones.current = [];
    };
  }, [editor]);

  // Diagnostics: set once per result. Monaco keeps the markers on their text while the user edits.
  useEffect(() => {
    if (!monaco || !editor) return;
    const model = editor.getModel();
    if (!model) return;
    const markers = toMarkers(diagnostics, model);
    const severity = {
      error: monaco.MarkerSeverity.Error,
      warning: monaco.MarkerSeverity.Warning,
      info: monaco.MarkerSeverity.Info,
    };
    monaco.editor.setModelMarkers(
      model,
      MARKER_OWNER,
      markers.map((marker) => ({
        startLineNumber: marker.startLineNumber,
        startColumn: marker.startColumn,
        endLineNumber: marker.endLineNumber,
        endColumn: marker.endColumn,
        severity: severity[marker.severity],
        message: marker.message,
        code: marker.code ?? undefined,
        source: "strucpp",
      })),
    );
    diagnosticCollection.current?.set(
      diagnosticDecorations(markers, (line) => model.getLineMaxColumn(line)),
    );

    const unlocated = diagnostics.filter(isUnlocated);
    editor.changeViewZones((accessor) => {
      for (const id of eofZones.current) accessor.removeZone(id);
      eofZones.current = unlocated.map((diagnostic) =>
        accessor.addZone({
          afterLineNumber: model.getLineCount(),
          heightInPx: 24,
          domNode: endOfFileRow(diagnostic),
        }),
      );
    });
    // Markers follow edits; re-running on every keystroke would move them back. Only a new
    // result (diagnostics identity) or a new editor resets them.
  }, [monaco, editor, modelVersion, diagnostics]);

  useEffect(() => {
    if (!monaco || !editor) return;
    return () => {
      const model = editor.getModel();
      if (model && !model.isDisposed()) monaco.editor.setModelMarkers(model, MARKER_OWNER, []);
    };
  }, [monaco, editor]);

  useEffect(() => {
    addressCollection.current?.set(addressDecorations(findAddressRanges(value)));
  }, [editor, modelVersion, value]);

  useEffect(() => {
    if (!editor) return;
    const lineCount = editor.getModel()?.getLineCount() ?? 0;
    extraCollection.current?.set([
      ...highlightDecorations(highlight, lineCount),
      ...(selection ? selectionDecorations(findIdentifierRanges(value, selection)) : []),
    ]);
  }, [editor, modelVersion, value, highlight, selection]);

  // The rung is marked and shown without moving the caret or the focus.
  useEffect(() => {
    if (!editor) return;
    const lines = rungFrom === null || rungTo === null ? null : ([rungFrom, rungTo] as const);
    rungCollection.current?.set(rungDecorations(lines, editor.getModel()?.getLineCount() ?? 0));
    if (lines) editor.revealLinesInCenterIfOutsideViewport(lines[0], lines[1]);
  }, [editor, modelVersion, rungFrom, rungTo]);
}

function endOfFileRow(diagnostic: Diagnostic): HTMLElement {
  const row = document.createElement("div");
  row.className = "st-eof-row";
  row.dataset.severity = diagnostic.severity;
  row.setAttribute("role", "note");
  const icon = document.createElement("span");
  icon.className = diagnostic.severity === "error" ? "st-glyph-error" : "st-glyph-warning";
  icon.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = "st-eof-label";
  label.textContent = "End of file";
  const message = document.createElement("span");
  message.className = "st-eof-message";
  message.textContent = diagnostic.message;
  row.append(icon, label, message);
  return row;
}

function DiffView({
  base,
  value,
  themeName,
  options,
  sideBySide,
  canSideBySide,
  onSideBySideChange,
  diffEditor,
  onMount,
  ariaLabel,
}: {
  base: string;
  value: string;
  themeName: string;
  options: Monaco.editor.IStandaloneEditorConstructionOptions;
  sideBySide: boolean;
  canSideBySide: boolean;
  onSideBySideChange: (sideBySide: boolean) => void;
  diffEditor: DiffCodeEditor | null;
  onMount: DiffOnMount;
  ariaLabel: string;
}) {
  const [summary, setSummary] = useState<{ added: number; removed: number; hunks: number } | null>(
    null,
  );

  // @monaco-editor/react disposes the diff's models before the diff editor on unmount, which
  // Monaco reports as an error. This cleanup runs first (parents before children in a removed
  // tree): detach and dispose the models here, so the library only disposes the editor.
  useEffect(() => {
    if (!diffEditor) return;
    return () => {
      const models = diffEditor.getModel();
      diffEditor.setModel(null);
      models?.original.dispose();
      models?.modified.dispose();
    };
  }, [diffEditor]);

  useEffect(() => {
    if (!diffEditor) return;
    const update = () => {
      const changes = diffEditor.getLineChanges();
      if (!changes) return;
      let added = 0;
      let removed = 0;
      for (const change of changes) {
        if (change.modifiedEndLineNumber >= change.modifiedStartLineNumber) {
          added += change.modifiedEndLineNumber - change.modifiedStartLineNumber + 1;
        }
        if (change.originalEndLineNumber >= change.originalStartLineNumber) {
          removed += change.originalEndLineNumber - change.originalStartLineNumber + 1;
        }
      }
      setSummary({ added, removed, hunks: changes.length });
    };
    const subscription = diffEditor.onDidUpdateDiff(update);
    update();
    return () => subscription.dispose();
  }, [diffEditor]);

  const diffOptions = useMemo<Monaco.editor.IStandaloneDiffEditorConstructionOptions>(
    () => ({
      ...options,
      readOnly: true,
      domReadOnly: true,
      originalEditable: false,
      renderSideBySide: sideBySide,
      useInlineViewWhenSpaceIsLimited: false,
      renderIndicators: true,
      renderMarginRevertIcon: false,
      enableSplitViewResizing: false,
      ignoreTrimWhitespace: false,
      renderOverviewRuler: true,
      originalAriaLabel: `${ariaLabel}, before`,
      modifiedAriaLabel: `${ariaLabel}, after`,
    }),
    [options, sideBySide, ariaLabel],
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border bg-sunken px-3 text-body-sm text-fg-muted">
        <span aria-live="polite">
          {summary === null
            ? "Comparing…"
            : summary.hunks === 0
              ? "No changes"
              : `+${summary.added} −${summary.removed} lines · ${summary.hunks} ${summary.hunks === 1 ? "change" : "changes"}`}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <IconAction
            label="Previous change"
            onClick={() => diffEditor?.goToDiff("previous")}
            disabled={!summary?.hunks}
          >
            <ChevronUpIcon aria-hidden="true" />
          </IconAction>
          <IconAction
            label="Next change"
            onClick={() => diffEditor?.goToDiff("next")}
            disabled={!summary?.hunks}
          >
            <ChevronDownIcon aria-hidden="true" />
          </IconAction>
          {canSideBySide ? (
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={sideBySide}
              onClick={() => onSideBySideChange(!sideBySide)}
            >
              {sideBySide ? <RowsIcon aria-hidden="true" /> : <Columns2Icon aria-hidden="true" />}
              {sideBySide ? "Unified" : "Side by side"}
            </Button>
          ) : null}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <DiffEditor
          original={base}
          modified={value}
          language={ST_LANGUAGE_ID}
          theme={themeName}
          options={diffOptions}
          onMount={onMount}
          loading={<EditorSkeleton />}
        />
      </div>
    </div>
  );
}

function IconAction({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Static placeholder lines while Monaco loads (no spinner for a whole pane: ai-plc-ui §5.7). */
export function EditorSkeleton() {
  const widths = ["w-40", "w-64", "w-56", "w-72", "w-48", "w-60", "w-32", "w-52"];
  return (
    <div role="status" aria-label="Loading the editor" className="flex flex-col gap-2 p-3 pl-12">
      {widths.map((w, i) => (
        <Skeleton key={i} className={cn("h-3", w)} />
      ))}
    </div>
  );
}
