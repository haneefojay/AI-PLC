"use client";

import { useEffect, useRef, useState } from "react";

export type FragmentToken =
  { status: "reading" } | { status: "missing" } | { status: "ready"; token: string };

/** The `token` from a URL fragment such as `#token=abc` (auth.md §5), or null. */
export function parseFragmentToken(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const token = params.get("token")?.trim();
  return token ? token : null;
}

/**
 * Reads the email token from the fragment once, then removes the fragment from the address bar
 * and history, so the token is not left behind or copied with the URL (design spec §12.4).
 */
export function useFragmentToken(): FragmentToken {
  const [state, setState] = useState<FragmentToken>({ status: "reading" });
  // Development runs effects twice: keep what the first run read before the fragment went away.
  const read = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (read.current === undefined) read.current = parseFragmentToken(window.location.hash);
    const token = read.current;
    if (window.location.hash) {
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    }
    // Reading the fragment can only happen in the browser, after the first render.
    setState(token ? { status: "ready", token } : { status: "missing" });
  }, []);
  return state;
}
