import type { IoSpec, SpecState } from "@aiplc/ts-contracts";

/** The conveyor of schemas/examples/io-spec/valid-start.json, for tests. */
export const CONVEYOR: IoSpec = {
  version: 1,
  io: [
    { tag: "START", description: "Start", type: "BOOL", direction: "input", address: 0 },
    {
      tag: "ESTOP",
      description: "Emergency stop",
      type: "BOOL",
      direction: "input",
      address: 1,
      role: "estop",
      active: "high",
    },
    { tag: "MOTOR", description: "Conveyor", type: "BOOL", direction: "output", address: 0 },
  ],
  timers: [],
  steps: ["Start the motor on START. Stop on emergency stop."],
  interlocks: [],
  assumptions: [],
  open_questions: [],
  scenarios: [
    { id: "normal", description: "Start", duration_s: 6, actions: [{ at_s: 3, press: "START" }] },
  ],
  assertions: [
    {
      id: "A1",
      text: "Starts promptly",
      expression: "eventually(MOTOR, within: 1s) after START",
    },
  ],
};

export function specState(change: Partial<SpecState> = {}): SpecState {
  return { revision: 1, draft: CONVEYOR, plant_id: null, messages: [], versions: [], ...change };
}
