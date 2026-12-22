"use client";

import { SendIcon } from "lucide-react";
import { useId, type Ref } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useIsApple } from "@/lib/use-platform";

import { MESSAGE_LIMIT } from "./agent-view";

/** The message field at the foot of the Agent pane; `Ctrl Enter` sends (design spec §14.2). */
export function Composer({
  value,
  onChange,
  onSend,
  disabledReason,
  note,
  first,
  textRef,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  /** Why nothing can be sent now; the text can still be written. */
  disabledReason: string | null;
  note?: string | null;
  /** Nothing was described yet. */
  first: boolean;
  textRef?: Ref<HTMLTextAreaElement>;
}) {
  const id = useId();
  const apple = useIsApple();
  const canSend = !disabledReason && value.trim() !== "" && value.length <= MESSAGE_LIMIT;
  const hint = disabledReason ?? note;
  return (
    <form
      className="flex shrink-0 flex-col gap-1.5 border-t border-border bg-panel p-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend();
      }}
    >
      <label htmlFor={id} className="text-label-md">
        {first ? "Describe your process" : "Message the agent"}
      </label>
      <Textarea
        id={id}
        ref={textRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={hint ? `${id}-hint` : undefined}
        aria-invalid={value.length > MESSAGE_LIMIT || undefined}
        placeholder={
          first ? "What starts it, what stops it, what must never happen" : "Ask for a change"
        }
        className="max-h-48 min-h-16 resize-none overflow-auto"
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
            if (canSend) onSend();
          }
        }}
      />
      <div className="flex items-start gap-2">
        <p id={`${id}-hint`} className="min-w-0 flex-1 text-body-sm text-fg-muted">
          {value.length > MESSAGE_LIMIT
            ? `${value.length} of ${MESSAGE_LIMIT} characters: shorten the message.`
            : hint}
        </p>
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={!canSend}
          aria-keyshortcuts={apple ? "Meta+Enter" : "Control+Enter"}
          title={`Send (${apple ? "⌘" : "Ctrl"} Enter)`}
        >
          <SendIcon aria-hidden="true" />
          Send
        </Button>
      </div>
    </form>
  );
}
