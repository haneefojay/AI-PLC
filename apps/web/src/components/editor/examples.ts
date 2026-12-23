// Example programs for the playground. Each compiles clean with the pinned compiler; the live
// end-to-end test (e2e/playground.live.spec.ts) checks that against the real API.
// The I/O follows the wastewater reference plant (plants/wastewater-sbr); tags the plant does not
// have use addresses it leaves free.

export interface StExample {
  id: string;
  fileName: string;
  title: string;
  summary: string;
  source: string;
}

export const ST_EXAMPLES: StExample[] = [
  {
    id: "motor_start_stop",
    fileName: "motor_start_stop.st",
    title: "Motor start/stop latch",
    summary: "Seal-in with stop, E-stop and a run-feedback fault",
    source:
      "PROGRAM motor_control\n  VAR\n    START_PB AT %IX0.0 : BOOL;\n    STOP_PB AT %IX0.1 : BOOL;\n    ESTOP AT %IX0.2 : BOOL;\n    RUN_FB AT %IX0.3 : BOOL;\n    MOTOR AT %QX0.0 : BOOL;\n    FAULT AT %QX0.1 : BOOL;\n    fb_timer : TON;\n  END_VAR\n  MOTOR := (START_PB OR MOTOR) AND NOT STOP_PB AND NOT ESTOP AND NOT FAULT;\n  fb_timer(IN := MOTOR AND NOT RUN_FB, PT := T#2s);\n  FAULT := (fb_timer.Q OR FAULT) AND NOT ESTOP;\nEND_PROGRAM\n\nCONFIGURATION Config0\n  RESOURCE Res0 ON PLC\n    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);\n    PROGRAM main_inst WITH main_task : motor_control;\n  END_RESOURCE\nEND_CONFIGURATION\n",
  },
  {
    id: "tank_fill",
    fileName: "tank_fill.st",
    title: "Tank fill with interlocks",
    summary: "High switch and dry-run protection",
    source:
      "PROGRAM tank_fill\n(* Fill T2 from T1 with P1. Stop at the high switch; stop if T1 runs dry for 5 s. *)\n  VAR\n    START_PB AT %IX0.0 : BOOL;\n    STOP_PB AT %IX0.1 : BOOL;   (* NC: TRUE while not pressed *)\n    ESTOP AT %IX0.2 : BOOL;     (* NC: TRUE while healthy *)\n    T1_LOW AT %IX0.4 : BOOL;\n    T2_HIGH AT %IX0.6 : BOOL;\n    P1_FEED AT %QX0.0 : BOOL;\n    running : BOOL;\n    t_dry_run : TON;\n  END_VAR\n\n  running := (START_PB OR running) AND STOP_PB AND ESTOP AND NOT t_dry_run.Q;\n  t_dry_run(IN := running AND T1_LOW, PT := T#5s);\n  P1_FEED := running AND NOT T2_HIGH AND NOT T1_LOW;\nEND_PROGRAM\n",
  },
  {
    id: "aeration_timer",
    fileName: "aeration_timer.st",
    title: "Timed aeration",
    summary: "Two TONs for an on and off cycle",
    source:
      "PROGRAM aeration_timer\n(* Run the air pump in a fixed cycle: 20 min on, 10 min off, while aeration is enabled. *)\n  VAR\n    AERATE_EN AT %IX1.1 : BOOL;\n    ESTOP AT %IX0.2 : BOOL;     (* NC: TRUE while healthy *)\n    AIR_PUMP AT %QX0.2 : BOOL;\n    t_on : TON;\n    t_off : TON;\n    pump_phase : BOOL;\n  END_VAR\n\n  t_on(IN := AERATE_EN AND pump_phase, PT := T#20m);\n  t_off(IN := AERATE_EN AND NOT pump_phase, PT := T#10m);\n  IF NOT AERATE_EN THEN\n    pump_phase := TRUE;\n  ELSIF t_on.Q THEN\n    pump_phase := FALSE;\n  ELSIF t_off.Q THEN\n    pump_phase := TRUE;\n  END_IF;\n  AIR_PUMP := AERATE_EN AND ESTOP AND pump_phase;\nEND_PROGRAM\n",
  },
  {
    id: "batch_counter",
    fileName: "batch_counter.st",
    title: "Batch counter",
    summary: "CTU with reset",
    source:
      "PROGRAM batch_counter\n(* Count completed decant cycles; raise BATCH_DONE after 12 and hold it until reset. *)\n  VAR\n    DECANT_DONE AT %IX1.2 : BOOL;\n    RESET_PB AT %IX1.3 : BOOL;\n    BATCH_DONE AT %QX0.7 : BOOL;\n    BATCH_COUNT AT %QW0 : INT;\n    batches : CTU;\n  END_VAR\n\n  batches(CU := DECANT_DONE, R := RESET_PB, PV := 12);\n  BATCH_DONE := batches.Q;\n  BATCH_COUNT := batches.CV;\nEND_PROGRAM\n",
  },
  {
    id: "sbr_sequence",
    fileName: "sbr_sequence.st",
    title: "SBR sequence",
    summary: "CASE step machine, six steps",
    source:
      "PROGRAM sbr_sequence\n(* Sequencing batch reactor: fill, aerate, settle, decant, waste sludge, then idle.\n   ESTOP or STOP_PB returns to idle with every output off. *)\n  VAR\n    START_PB AT %IX0.0 : BOOL;\n    STOP_PB AT %IX0.1 : BOOL;   (* NC: TRUE while not pressed *)\n    ESTOP AT %IX0.2 : BOOL;     (* NC: TRUE while healthy *)\n    T2_LOW AT %IX0.5 : BOOL;\n    T2_HIGH AT %IX0.6 : BOOL;\n    TURBIDITY AT %IW0 : INT;    (* 0..1000 NTU *)\n    P1_FEED AT %QX0.0 : BOOL;\n    P2_DECANT AT %QX0.1 : BOOL;\n    AIR_PUMP AT %QX0.2 : BOOL;\n    SLUDGE_VALVE AT %QX0.3 : BOOL;\n    step : INT := 0;\n    t_aerate : TON;\n    t_settle : TON;\n    t_sludge : TON;\n  END_VAR\n  VAR CONSTANT\n    TURBIDITY_MAX : INT := 40; (* NTU *)\n  END_VAR\n\n  IF NOT ESTOP OR NOT STOP_PB THEN\n    step := 0;\n  END_IF;\n\n  CASE step OF\n    0: (* idle *)\n      IF START_PB AND ESTOP AND STOP_PB THEN\n        step := 1;\n      END_IF;\n    1: (* fill *)\n      IF T2_HIGH THEN\n        step := 2;\n      END_IF;\n    2: (* aerate *)\n      IF t_aerate.Q THEN\n        step := 3;\n      END_IF;\n    3: (* settle *)\n      IF t_settle.Q AND TURBIDITY <= TURBIDITY_MAX THEN\n        step := 4;\n      END_IF;\n    4: (* decant *)\n      IF T2_LOW THEN\n        step := 5;\n      END_IF;\n    5: (* waste sludge *)\n      IF t_sludge.Q THEN\n        step := 0;\n      END_IF;\n  ELSE\n    step := 0;\n  END_CASE;\n\n  t_aerate(IN := step = 2, PT := T#45m);\n  t_settle(IN := step = 3, PT := T#30m);\n  t_sludge(IN := step = 5, PT := T#90s);\n\n  P1_FEED := step = 1 AND NOT T2_HIGH;\n  AIR_PUMP := step = 2;\n  P2_DECANT := step = 4;\n  SLUDGE_VALVE := step = 5;\nEND_PROGRAM\n",
  },
];

export function findExample(id: string): StExample | undefined {
  return ST_EXAMPLES.find((example) => example.id === id);
}
