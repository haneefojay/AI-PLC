"use client";

import type { LadderSourceMap } from "@aiplc/ts-contracts";
import { useQuery } from "@tanstack/react-query";

import { StEditor, type StEditorProps } from "@/components/editor/st-editor";
import { programLadderQuery } from "@/lib/api/ladder";

import { selectedLines, useLadderSelection, type LadderSelectionStore } from "./ladder-selection";

export interface RungStEditorProps extends Omit<StEditorProps, "rungLines"> {
  rungSelection: LadderSelectionStore;
  /** The ladder version whose ST this text is; null when it is not a ladder's ST. */
  ladderId: string | null;
  /** The editor is on screen: a selection made elsewhere is brought into view when it appears. */
  shown?: boolean;
}

/**
 * The ST editor sharing the ladder's selection (design spec §15.4). It alone draws again when the
 * selection changes, not the workspace around it.
 */
export function RungStEditor({
  rungSelection,
  ladderId,
  shown = true,
  onCursorChange,
  ...props
}: RungStEditorProps) {
  const ladder = useQuery({ ...programLadderQuery(ladderId ?? ""), enabled: ladderId !== null });
  const map: LadderSourceMap | null = (ladderId && ladder.data?.source_map) || null;
  const lines = selectedLines(useLadderSelection(rungSelection), map);
  return (
    <StEditor
      {...props}
      rungLines={shown ? lines : null}
      onCursorChange={(position) => {
        onCursorChange?.(position);
        if (shown && map) rungSelection.followLine(position.line, map);
      }}
    />
  );
}
