"use client";

import { CircleIcon, WifiOffIcon } from "lucide-react";
import type { ReactNode } from "react";

import { StatusBar, StatusBarItem } from "@/components/shell/status-bar";
import { useOnlineStatus } from "@/lib/use-online-status";

/**
 * The plants screens' status bar (design spec §11.3): connection, then what is playing; on the
 * right the contract, the plant and the toolchain that recorded the trace.
 */
export function PlantsStatusBar({ start, end }: { start?: ReactNode; end?: ReactNode }) {
  const online = useOnlineStatus();
  return (
    <StatusBar
      start={
        <>
          {online ? (
            <StatusBarItem>
              <CircleIcon aria-hidden="true" />
              Online
            </StatusBarItem>
          ) : (
            <StatusBarItem tone="danger">
              <WifiOffIcon aria-hidden="true" />
              Offline
            </StatusBarItem>
          )}
          {start}
        </>
      }
      end={
        <>
          <StatusBarItem className="border-r-0 border-l">plants.v1</StatusBarItem>
          {end}
        </>
      }
    />
  );
}
