/**
 * `F6` / `Shift F6`: focus moves between the workspace's regions (design spec §7, §13.12), in
 * document order: top bar, left pane, editor, dock, right pane. A region that is collapsed to
 * nothing is skipped; the collapsed dock keeps its bar, so it still takes focus.
 */

/** Marks a region; its value is only a name for tests and debugging. */
export const WORKSPACE_REGION = "data-workspace-region";

const FOCUSABLE =
  'a[href], button, input:not([type="hidden"]), textarea, select, [role="textbox"], [tabindex]';

function isReachable(element: HTMLElement): boolean {
  return (
    element.isConnected &&
    element.tabIndex >= 0 &&
    !element.matches(":disabled") &&
    element.closest("[inert]") === null &&
    element.getClientRects().length > 0
  );
}

function isRegionShown(region: HTMLElement): boolean {
  return region.closest("[inert]") === null && region.getClientRects().length > 0;
}

/** Where focus lands in a region: where it last was, else the code, the current item, the first control. */
function targetIn(region: HTMLElement, last: HTMLElement | undefined): HTMLElement {
  if (last && region.contains(last) && isReachable(last)) return last;
  const all = [...region.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(isReachable);
  return (
    all.find((element) =>
      element.matches('.monaco-editor [role="textbox"], .monaco-editor textarea'),
    ) ??
    all.find((element) => element.getAttribute("aria-current") === "true") ??
    all[0] ??
    region
  );
}

/** Focuses a region by name; false when it is not on screen. */
export function focusRegion(root: HTMLElement, name: string): boolean {
  const region = root.querySelector<HTMLElement>(`[${WORKSPACE_REGION}="${name}"]`);
  if (!region || !isRegionShown(region)) return false;
  targetIn(region, undefined).focus();
  return true;
}

/**
 * Moves focus to the next or previous region. From between two regions (a separator) or outside
 * them all (the header), it goes to the nearest one in that direction, and wraps at the ends.
 */
export function moveRegionFocus(
  root: HTMLElement,
  step: 1 | -1,
  lastFocused: WeakMap<HTMLElement, HTMLElement>,
): void {
  const regions = [...root.querySelectorAll<HTMLElement>(`[${WORKSPACE_REGION}]`)].filter(
    isRegionShown,
  );
  if (regions.length === 0) return;
  const from = document.activeElement ?? document.body;
  const at = regions.findIndex((region) => region.contains(from));
  let next: HTMLElement;
  if (at !== -1) {
    next = regions[(at + step + regions.length) % regions.length];
  } else if (step === 1) {
    next =
      regions.find(
        (region) => from.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING,
      ) ?? regions[0];
  } else {
    next =
      regions.findLast(
        (region) => from.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_PRECEDING,
      ) ?? regions[regions.length - 1];
  }
  targetIn(next, lastFocused.get(next)).focus();
}
