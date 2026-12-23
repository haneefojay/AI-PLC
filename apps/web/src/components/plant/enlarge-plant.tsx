"use client";

import { Maximize2Icon, TriangleAlertIcon } from "lucide-react";

import { formatSeconds } from "@/components/trace/trace-math";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

import { PlantView, type PlantViewProps } from "./plant-view";

export type EnlargePlantProps = Pick<PlantViewProps, "plant" | "snapshot" | "cursorMs"> & {
  /** How many faults are injected at the cursor. */
  faults: number;
};

/**
 * Opens the plant drawing at nearly the window's size, at the same cursor (design spec §16.5): the
 * text of a large plant is small beside its trace. Playback goes on while it is open.
 */
export function EnlargePlant({ plant, snapshot, cursorMs, faults }: EnlargePlantProps) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="xs">
          <Maximize2Icon aria-hidden="true" />
          Enlarge
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[calc(100dvh-3rem)] flex-col p-4 sm:max-w-[calc(100%-3rem)]">
        <div className="flex shrink-0 flex-wrap items-center gap-2 pr-10">
          <DialogTitle>{plant.spec.name}</DialogTitle>
          <DialogDescription>at {formatSeconds(cursorMs)} s</DialogDescription>
          {faults ? (
            <Badge variant="warning">
              <TriangleAlertIcon aria-hidden="true" />
              {faults} {faults === 1 ? "fault" : "faults"} injected
            </Badge>
          ) : null}
        </div>
        <div className="min-h-0 flex-1">
          <PlantView plant={plant} snapshot={snapshot} cursorMs={cursorMs} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
