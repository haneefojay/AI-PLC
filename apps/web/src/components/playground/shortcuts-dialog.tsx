"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useIsApple } from "@/lib/use-platform";

interface Shortcut {
  keys: string[][];
  /** Where Apple platforms use different keys (Monaco's own bindings). */
  appleKeys?: string[][];
  action: string;
}

/** The editor's and the dock's shortcuts, the same in the playground and the workspace. */
const EDITOR_SHORTCUTS: Shortcut[] = [
  { keys: [["F8"], ["Shift", "F8"]], action: "Next / previous problem" },
  { keys: [["Mod", "Shift", "M"]], action: "Focus the problems list" },
  { keys: [["Ctrl", "G"]], action: "Go to line" },
  {
    keys: [["Ctrl", "M"]],
    appleKeys: [["Ctrl", "Shift", "M"]],
    action: "Let Tab leave the editor instead of indenting (toggle)",
  },
  { keys: [["Ctrl", "Space"]], action: "Snippets: ton, tof, ctu, case, if, var" },
  { keys: [["↑"], ["↓"], ["Enter"]], action: "Problems list: move, open the line" },
  { keys: [["Esc"]], action: "From the dock, return to the editor" },
  { keys: [["?"]], action: "This sheet (when not typing)" },
];

/** The playground's shortcuts (design spec §7). `Mod` is Ctrl, or ⌘ on Apple platforms. */
export const PLAYGROUND_SHORTCUTS: Shortcut[] = [
  { keys: [["Mod", "B"], ["F7"]], action: "Compile now" },
  ...EDITOR_SHORTCUTS,
];

/** The workspace's shortcuts (design spec §7, §13.12). */
export const WORKSPACE_SHORTCUTS: Shortcut[] = [
  { keys: [["Mod", "Enter"]], action: "Send the message to the agent" },
  { keys: [["Mod", "Shift", "Enter"]], action: "Run, or in the Spec view confirm or generate" },
  { keys: [["Mod", "."]], action: "Stop run" },
  { keys: [["Mod", "S"]], action: "Save version" },
  { keys: [["Mod", "B"], ["F7"]], action: "Compile now" },
  { keys: [["Alt", "Shift", "1"]], action: "ST view; on a run, the report" },
  { keys: [["Alt", "Shift", "2"]], action: "Changes view; on a run, the program" },
  { keys: [["Alt", "Shift", "3"]], action: "Spec view" },
  { keys: [["Alt", "Shift", "4"]], action: "Ladder view, for a ladder program" },
  { keys: [["←"], ["→"], ["↑"], ["↓"]], action: "Ladder: move between elements and rungs" },
  { keys: [["+"], ["−"], ["0"]], action: "Ladder and trace: zoom in, out, reset" },
  { keys: [["F6"], ["Shift", "F6"]], action: "Next / previous pane" },
  { keys: [["Ctrl", "Shift", "1"]], action: "Collapse or expand the Program pane" },
  { keys: [["Ctrl", "Shift", "2"]], action: "Collapse or expand the evidence dock" },
  { keys: [["Ctrl", "Shift", "3"]], action: "Collapse or expand the Agent pane" },
  ...EDITOR_SHORTCUTS,
];

export function modifierLabel(apple: boolean): string {
  return apple ? "⌘" : "Ctrl";
}

/** "Ctrl B or F7" / "⌘ B or F7", for tooltips. */
export function shortcutText(keys: string[][], apple: boolean): string {
  return keys
    .map((combo) => combo.map((key) => (key === "Mod" ? modifierLabel(apple) : key)).join(" "))
    .join(" or ");
}

export function ShortcutsDialog({
  open,
  onOpenChange,
  shortcuts = PLAYGROUND_SHORTCUTS,
  place = "playground",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shortcuts?: Shortcut[];
  /** Where the shortcuts work, for the description. */
  place?: "playground" | "workspace";
}) {
  const apple = useIsApple();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Shortcuts in the {place}. None of them deploys or touches hardware.
          </DialogDescription>
        </DialogHeader>
        <table className="w-full text-body-md">
          <thead className="sr-only">
            <tr>
              <th scope="col">Keys</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {shortcuts.map((shortcut) => (
              <tr key={shortcut.action} className="border-b border-border last:border-0">
                <td className="py-1.5 pr-4 align-top whitespace-nowrap">
                  {((apple && shortcut.appleKeys) || shortcut.keys).map((combo, index) => (
                    <span key={combo.join("+")}>
                      {index > 0 ? <span className="px-1 text-fg-muted">or</span> : null}
                      {combo.map((key) => (
                        <kbd
                          key={key}
                          className="mr-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-border bg-sunken px-1 font-mono text-code-sm text-fg"
                        >
                          {key === "Mod" ? modifierLabel(apple) : key}
                        </kbd>
                      ))}
                    </span>
                  ))}
                </td>
                <td className="py-1.5 text-fg">{shortcut.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DialogContent>
    </Dialog>
  );
}
