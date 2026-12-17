"use client";

import { useSyncExternalStore } from "react";

const noSubscription = () => () => {};

/** False during server rendering and hydration, true afterwards: for browser-only state. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}

/** Apple platforms label shortcuts with ⌘ instead of Ctrl (design spec §7). */
export function isApplePlatform(platform: string): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

function readPlatform(): string {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return nav.userAgentData?.platform || nav.platform || "";
}

/** Whether to show ⌘ for the Ctrl/Cmd modifier. */
export function useIsApple(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => isApplePlatform(readPlatform()),
    () => false,
  );
}

/** The key under focus is in a text field or the code editor, where typed keys are text. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(".monaco-editor")) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return target.matches("input, textarea, select");
}
