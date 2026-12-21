"use client";

import { StatusBadge } from "@/components/domain";
import { WorkspaceLayout, WorkspacePane } from "@/components/shell/workspace-layout";

// Motor start/stop reference plant (plants/motor-start-stop): its I/O, assertions and golden program.
const IO = [
  ["START_PB", "%IX0.0", "Start pushbutton"],
  ["STOP_PB", "%IX0.1", "Stop pushbutton"],
  ["ESTOP", "%IX0.2", "Emergency stop"],
  ["RUN_FB", "%IX0.3", "Motor run feedback"],
  ["MOTOR", "%QX0.0", "Motor contactor"],
  ["FAULT", "%QX0.1", "Fault lamp"],
] as const;

const ASSERTIONS = [
  ["A1", "The motor starts within 0.5 s of START."],
  ["A3", "STOP switches the motor off within 0.3 s."],
  ["A4", "After the E-stop is released, the motor stays off until START is pressed again."],
  ["A5", "A motor that does not confirm it runs trips the fault lamp within 3 s."],
] as const;

const SOURCE = `PROGRAM motor_control
  VAR
    START_PB AT %IX0.0 : BOOL;
    STOP_PB AT %IX0.1 : BOOL;
    ESTOP AT %IX0.2 : BOOL;
    RUN_FB AT %IX0.3 : BOOL;
    MOTOR AT %QX0.0 : BOOL;
    FAULT AT %QX0.1 : BOOL;
    fb_timer : TON;
  END_VAR
  MOTOR := (START_PB OR MOTOR) AND NOT STOP_PB AND NOT ESTOP AND NOT FAULT;
  fb_timer(IN := MOTOR AND NOT RUN_FB, PT := T#2s);
  FAULT := (fb_timer.Q OR FAULT) AND NOT ESTOP;
END_PROGRAM`;

/**
 * The workspace layout with sample panes: pixel sizes, collapse buttons, Ctrl Shift 1/2/3 and
 * saved sizes. It saves under its own key, so trying it here leaves the real workspace alone.
 */
export function WorkspaceLayoutSample() {
  return (
    <div className="flex h-140 min-w-0 flex-col overflow-hidden rounded border border-border">
      <WorkspaceLayout
        storageKey="zoralogic-workbench-layout"
        left={
          <WorkspacePane title="Program" pane="left">
            <ul className="flex flex-col gap-1 p-3 text-body-md">
              {IO.map(([tag, address, description]) => (
                <li key={tag} className="flex items-baseline gap-2">
                  <span className="font-mono text-code-md font-semibold">{tag}</span>
                  <span className="font-mono text-code-sm text-fg-muted">{address}</span>
                  <span className="truncate text-body-sm text-fg-muted">{description}</span>
                </li>
              ))}
            </ul>
          </WorkspacePane>
        }
        centre={
          <WorkspacePane title="motor_start_stop.st">
            <pre className="p-3 font-mono text-code-md">{SOURCE}</pre>
          </WorkspacePane>
        }
        bottom={
          <WorkspacePane title="Evidence" pane="bottom">
            <ul className="flex flex-col gap-1 p-3 text-body-md">
              {ASSERTIONS.map(([id, text]) => (
                <li key={id} className="flex items-baseline gap-2">
                  <span className="font-mono text-code-md">{id}</span>
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </WorkspacePane>
        }
        right={
          <WorkspacePane title="Runs" pane="right">
            <ul className="flex flex-col gap-2 p-3 text-body-md">
              <li className="flex items-center gap-2">
                <StatusBadge tone="success" label="Passed" />
                <span>v3 · Motor start/stop</span>
              </li>
              <li className="flex items-center gap-2">
                <StatusBadge tone="danger" label="Failed" />
                <span>v2 · Motor start/stop · 1 failed</span>
              </li>
            </ul>
          </WorkspacePane>
        }
      />
    </div>
  );
}
