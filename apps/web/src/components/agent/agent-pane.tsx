"use client";

import type { Usage } from "@aiplc/ts-contracts";
import { HistoryIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { toast } from "sonner";

import { ErrorState } from "@/components/domain/error-state";
import { StatusBadge } from "@/components/domain/status-badge";
import { WorkspacePaneToggle } from "@/components/shell/workspace-layout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";

import { budgetWords } from "./agent-view";
import { Composer } from "./composer";
import { OpenQuestions, SpecConversation, TurnFailureNote } from "./spec-conversation";
import { count, isConfirmed, specCounts } from "./spec-model";
import type { SpecSnapshot, SpecSync } from "./spec-sync";

const EXAMPLE =
  "A conveyor starts when I press START and stops when I press STOP or the emergency stop. After an emergency stop it must not restart until START is pressed again.";

export interface AgentPaneProps {
  snapshot: SpecSnapshot;
  sync: SpecSync;
  usage: Usage | undefined;
  /** "Tank fill and drain · level 3", "No plant · level 1". */
  plantLabel: string;
  readOnly: boolean;
  emailVerified: boolean;
  online: boolean;
  runActive: boolean;
  plantBusy?: boolean;
  /** Runs just before a message is sent. */
  onBeforeSend?: () => void;
  onShowHistory: () => void;
  onOpenSpec: () => void;
  composerRef?: Ref<HTMLTextAreaElement>;
  /** The rounds of the run on screen and the explanation. */
  children?: ReactNode;
}

/** The right pane from F5: the conversation, the spec, the rounds (design spec §14.2). */
export function AgentPane(props: AgentPaneProps) {
  const { snapshot, sync, readOnly, runActive } = props;
  const { server, draft, pending, failure } = snapshot;
  const [text, setText] = useState("");
  const budget = budgetWords(props.usage);
  const messages = server?.messages ?? [];
  const blocked = snapshot.problems.some((p) => p.blocks === "save");

  const send = async (message: string) => {
    const typed = message === text.trim();
    if (typed) setText("");
    props.onBeforeSend?.();
    const stored = await sync.send(message);
    if (stored) return;
    // The text comes back, unless something else was typed meanwhile.
    setText((now) => now || message);
    if (!sync.getSnapshot().failure) {
      toast.error("The message was not sent", {
        description: "Your last edits of the spec could not be saved first.",
      });
    }
  };

  // Follow the conversation while the engineer is at its end; never pull them back to it.
  const bodyRef = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const follow = `${messages.length}:${pending?.reply.length ?? -1}:${failure ? 1 : 0}`;
  useEffect(() => {
    const body = bodyRef.current;
    if (body && atEnd.current) body.scrollTop = body.scrollHeight;
  }, [follow]);

  const disabledReason = props.plantBusy
    ? "Finish saving the plant first"
    : snapshot.status !== "ready"
      ? "Loading the conversation…"
      : !props.online
        ? "Offline"
        : !props.emailVerified
          ? "Verify your email to use the agent"
          : pending
            ? "Waiting for the agent's reply"
            : snapshot.sync.kind === "conflict"
              ? "Choose which draft to keep first"
              : blocked
                ? "Fix the marked cells of the spec first"
                : messages.length >= 80
                  ? "This conversation reached its limit. Edit the spec directly."
                  : null;

  return (
    // Clipped, so that nothing of a folded pane shows or widens the page.
    <section
      aria-labelledby="agent-pane-title"
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-panel"
    >
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-3">
        <h2 id="agent-pane-title" className="text-title-sm">
          Agent
        </h2>
        <div className="ml-auto flex min-w-0 items-center gap-1">
          {budget ? (
            <span
              title="AI budget this month"
              data-testid="agent-budget"
              className={cn(
                "flex min-w-0 items-center gap-1 truncate text-body-sm tabular-nums",
                budget.none ? "text-warning-text" : "text-fg-muted",
              )}
            >
              {budget.none ? <TriangleAlertIcon aria-hidden="true" className="size-3.5" /> : null}
              <span className="sr-only">AI budget this month </span>
              {budget.words}
            </span>
          ) : null}
          <Button size="xs" variant="ghost" onClick={props.onShowHistory}>
            <HistoryIcon aria-hidden="true" />
            Run history
          </Button>
          <WorkspacePaneToggle pane="right" />
        </div>
      </div>

      <div
        ref={bodyRef}
        tabIndex={0}
        role="region"
        aria-label="Agent activity"
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-3 focus-visible:-outline-offset-2"
        onScroll={(event) => {
          const el = event.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
      >
        {snapshot.status === "error" ? (
          <ErrorState
            title="Could not load the conversation"
            error={snapshot.error}
            onRetry={() => void sync.load()}
          />
        ) : snapshot.status === "loading" ? (
          <div
            className="flex flex-col gap-2"
            aria-busy="true"
            aria-label="Loading the conversation"
          >
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : !messages.length && !pending && !draft ? (
          <Welcome readOnly={readOnly} onExample={() => setText(EXAMPLE)} />
        ) : (
          <SpecConversation messages={messages} pending={pending} />
        )}
        {draft && !pending ? (
          <>
            {draft.open_questions.length && !readOnly ? (
              <OpenQuestions
                questions={draft.open_questions}
                disabled={disabledReason !== null}
                onSend={(message) => void send(message)}
              />
            ) : null}
            <SpecBlock {...props} />
          </>
        ) : null}
        {props.children}
        {failure && !readOnly ? (
          <TurnFailureNote
            failure={failure}
            onRetry={() => {
              setText((now) => (now === failure.message ? "" : now));
              void send(failure.message);
            }}
            onDismiss={() => sync.clearFailure()}
          />
        ) : null}
      </div>

      <div aria-live="polite" className="sr-only">
        {pending
          ? "Reading your description"
          : snapshot.lastReply && `Agent: ${snapshot.lastReply}`}
      </div>
      {readOnly ? null : (
        <Composer
          value={text}
          onChange={setText}
          onSend={() => void send(text.trim())}
          disabledReason={disabledReason}
          note={
            runActive
              ? "Changes the draft for the next version, not the run in progress."
              : budget?.none
                ? "Not enough AI budget is left this month."
                : null
          }
          first={!messages.length && !draft}
          textRef={props.composerRef}
        />
      )}
    </section>
  );
}

function Welcome({ readOnly, onExample }: { readOnly: boolean; onExample: () => void }) {
  if (readOnly) return <p className="text-body-md text-fg-muted">Nothing was described yet.</p>;
  return (
    <div className="flex flex-col items-start gap-2 text-body-md">
      <h3 className="text-title-sm">Describe what the machine must do</h3>
      <p className="text-fg-muted">
        The agent turns your description into a spec for you to check. Nothing is generated until
        you confirm it. Say:
      </p>
      <ul className="list-disc pl-5 text-fg-muted">
        <li>the inputs: buttons, switches, sensors</li>
        <li>the outputs: motors, valves, lamps</li>
        <li>the sequence, with its times and limits</li>
        <li>what must never happen</li>
      </ul>
      <p className="text-fg-muted">
        Choose a plant first to check against its simulation. Without one, only scripted inputs are
        checked.
      </p>
      <Button size="sm" variant="outline" onClick={onExample}>
        Use an example
      </Button>
    </div>
  );
}

function SpecBlock({ snapshot, plantLabel, onOpenSpec }: AgentPaneProps) {
  const { draft, server, plantId } = snapshot;
  if (!draft || !server) return null;
  const c = specCounts(draft);
  const confirmed = isConfirmed(draft, plantId ?? null, server.versions);
  const latest = server.versions.at(-1);
  return (
    <section
      aria-labelledby="agent-spec-title"
      className="flex flex-col items-start gap-1.5 rounded-sm border border-border p-2.5"
    >
      <div className="flex w-full items-center gap-2">
        <h3 id="agent-spec-title" className="text-title-sm">
          Spec
        </h3>
        {confirmed && latest ? (
          <StatusBadge
            tone="neutral"
            label={`v${server.versions.length} confirmed ${formatTime(latest.created_at)}`}
          />
        ) : (
          <StatusBadge tone="action" label="Needs you" />
        )}
      </div>
      <p className="text-body-md">
        {[
          count(c.inputs, "input"),
          count(c.outputs, "output"),
          count(c.steps, "step"),
          count(c.interlocks, "interlock"),
          count(c.checks, "check"),
        ].join(" · ")}
      </p>
      <p className="text-body-sm text-fg-muted">{plantLabel}</p>
      <Button size="xs" variant="outline" onClick={onOpenSpec}>
        {confirmed ? "Open the spec" : "Review the spec"}
      </Button>
    </section>
  );
}
