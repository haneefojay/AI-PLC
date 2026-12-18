"use client";

import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { handleUnauthorized } from "@/components/session/session";
import { createQueryClient } from "@/lib/api/query";

/**
 * One QueryClient per browser session (created lazily so server renders never share it). A
 * `401 unauthorized` from any call ends the session in the client (docs/specs/auth.md §12.1).
 */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => {
    const created: QueryClient = createQueryClient({
      onUnauthorized: () => handleUnauthorized(created),
    });
    return created;
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
