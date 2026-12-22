"use client";

import type { SpecTurn } from "@aiplc/ts-contracts";
import { LoaderCircleIcon, RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateTime, formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";

import { answersMessage, failureWords } from "./agent-view";
import type { SpecSnapshot } from "./spec-sync";

/** One entry of the log: author and time, then the text. Not a chat bubble (design spec §14.2). */
function Entry({
  author,
  time,
  children,
}: {
  author: "You" | "Agent";
  time?: string;
  children: React.ReactNode;
}) {
  return (
    <article
      aria-label={author === "You" ? "Your message" : "Agent's reply"}
      className={cn(
        "flex flex-col gap-0.5 border-l-2 py-0.5 pl-2.5",
        author === "You" ? "border-border-strong" : "border-transparent",
      )}
    >
      <p className="flex items-baseline gap-2 text-label-sm text-fg-muted">
        {author}
        {time ? (
          <time dateTime={time} title={formatDateTime(time)} className="font-normal">
            {formatTime(time)}
          </time>
        ) : null}
      </p>
      <div className="text-body-md break-words whitespace-pre-wrap text-fg">{children}</div>
    </article>
  );
}

/** The conversation, oldest first, with the reply being prepared at its end. */
export function SpecConversation({
  messages,
  pending,
}: {
  messages: readonly SpecTurn[];
  pending: SpecSnapshot["pending"];
}) {
  return (
    <div role="group" aria-label="Conversation" className="flex flex-col gap-3">
      {messages.map((m, i) => (
        <Entry key={i} author={m.role === "user" ? "You" : "Agent"} time={m.created_at}>
          {m.text}
        </Entry>
      ))}
      {pending ? (
        <>
          <Entry author="You">{pending.message}</Entry>
          <Entry author="Agent">
            {pending.reply || (
              <span className="flex items-center gap-1.5 text-fg-muted">
                <LoaderCircleIcon
                  aria-hidden="true"
                  className="size-3.5 animate-spin motion-reduce:animate-none"
                />
                Reading your description…
              </span>
            )}
          </Entry>
        </>
      ) : null}
    </div>
  );
}

/** Why the last message got no reply, and Retry. The text itself is back in the composer. */
export function TurnFailureNote({
  failure,
  onRetry,
  onDismiss,
}: {
  failure: NonNullable<SpecSnapshot["failure"]>;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const words = failureWords(failure.why);
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-1.5 rounded-sm border border-warning-border bg-warning-surface p-2.5"
    >
      <p className="flex items-start gap-1.5 text-title-sm text-warning-text">
        <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        {words.title}
      </p>
      <p className="text-body-md text-fg">{words.detail}</p>
      <div className="flex gap-2">
        <Button size="xs" variant="outline" onClick={onRetry}>
          <RotateCwIcon aria-hidden="true" />
          Retry
        </Button>
        <Button size="xs" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </div>
  );
}

/** The draft's open questions as answerable items; one button sends the answers together. */
export function OpenQuestions({
  questions,
  disabled,
  onSend,
}: {
  questions: readonly string[];
  disabled: boolean;
  onSend: (message: string) => void;
}) {
  const id = useId();
  // Kept by question, so a new draft with other questions starts empty.
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const message = answersMessage(
    questions,
    questions.map((q) => answers[q] ?? ""),
  );
  return (
    <form
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-2 rounded-sm border border-action-border bg-panel p-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (message && !disabled) onSend(message);
      }}
    >
      <h3 id={`${id}-title`} className="text-title-sm">
        {questions.length === 1 ? "1 open question" : `${questions.length} open questions`}
      </h3>
      <ol className="flex flex-col gap-2">
        {questions.map((question, i) => (
          <li key={question} className="flex flex-col gap-1">
            <label htmlFor={`${id}-${i}`} className="text-body-md">
              {question}
            </label>
            <Input
              id={`${id}-${i}`}
              value={answers[question] ?? ""}
              maxLength={600}
              onChange={(event) => setAnswers({ ...answers, [question]: event.target.value })}
            />
          </li>
        ))}
      </ol>
      <div>
        <Button type="submit" size="sm" variant="action" disabled={disabled || !message}>
          Send answers
        </Button>
      </div>
    </form>
  );
}
