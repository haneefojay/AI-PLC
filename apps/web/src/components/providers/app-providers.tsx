"use client";

import type { ReactNode } from "react";

import { SessionEvents } from "@/components/session/session";
import { StepUpProvider } from "@/components/session/step-up";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

import { QueryProvider } from "./query-provider";

/** Client providers shared by every route. */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryProvider>
      <SessionEvents />
      <TooltipProvider>
        <StepUpProvider>
          {children}
          <Toaster />
        </StepUpProvider>
      </TooltipProvider>
    </QueryProvider>
  );
}
