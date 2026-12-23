(*
  Wastewater treatment (SBR), version 3
  Draft — requires engineer review

  PASSED. 8 of 8 scenarios passed on the simulated plant Wastewater treatment (SBR).

  Program:  Version 3
  Compiler: strucpp 1.0.0

  The program starts after the empty line below this comment and is exactly the saved text. Its
  SHA-256 is 0cbac2125ecb7f80f5891566a07f0e1bef9c748ad6028d426e1485ac9e74937f.

  The I/O addresses are for the OpenPLC runtime. In CODESYS %QW0 and %QX0.0 are the same memory,
  and so are %IW0 and %IX0.0, so one variable would overwrite another. Change the addresses before
  you use this program there.
*)

(* Golden program for plants/wastewater-sbr: must pass every assertion and safety rule. *)
PROGRAM wastewater_control
  VAR CONSTANT
    (* Every process time and limit, in one place. Changing one makes a new program version,
       which must be verified again. *)
    FEED_LIMIT : TIME := T#9s;       (* T2 must reach its high float within this time *)
    AERATE_TIME : TIME := T#3s;
    SETTLE_MIN : TIME := T#2s;       (* settling never ends earlier *)
    SETTLE_LIMIT : TIME := T#6s;     (* settling never lasts longer *)
    DECANT_LIMIT : TIME := T#8s;     (* T2 must reach its low float within this time *)
    DESLUDGE_TIME : TIME := T#1500ms;
    CLEAR_NTU : INT := 50;           (* settled water reads below this *)
  END_VAR
  VAR
    START_PB AT %IX0.0 : BOOL;
    STOP_PB AT %IX0.1 : BOOL;        (* normally closed: FALSE while pressed *)
    ESTOP AT %IX0.2 : BOOL;          (* normally closed: FALSE while pressed *)
    MODE_SEL AT %IX0.3 : BOOL;       (* TRUE = auto *)
    T1_LOW AT %IX0.4 : BOOL;
    T2_LOW AT %IX0.5 : BOOL;
    T2_HIGH AT %IX0.6 : BOOL;
    T2_OVERFLOW AT %IX0.7 : BOOL;
    T3_HIGH AT %IX1.0 : BOOL;
    TURBIDITY AT %IW0 : INT;         (* NTU *)
    P1_FEED AT %QX0.0 : BOOL;
    P2_DECANT AT %QX0.1 : BOOL;
    AIR_PUMP AT %QX0.2 : BOOL;
    SLUDGE_VALVE AT %QX0.3 : BOOL;
    LAMP_RUN AT %QX0.4 : BOOL;
    LAMP_FAULT AT %QX0.5 : BOOL;
    BUZZER AT %QX0.6 : BOOL;
    step : INT := 0;                 (* 0 idle, 1 feed, 2 aerate, 3 settle, 4 decant, 5 desludge *)
    alarm : BOOL;                    (* stops the cycle until STOP *)
    sensor_fault : BOOL;             (* lights the fault lamp until STOP; the cycle goes on *)
    ignore_sensor : BOOL;            (* this cycle settles by time only *)
    feed_timer : TON;
    aerate_timer : TON;
    settle_min_timer : TON;
    settle_limit_timer : TON;
    decant_timer : TON;
    desludge_timer : TON;
  END_VAR
  (* START begins a cycle when the plant is idle. STOP acknowledges the faults. *)
  IF START_PB AND step = 0 AND NOT alarm THEN
    step := 1;
  END_IF;
  IF NOT STOP_PB THEN
    alarm := FALSE;
    sensor_fault := FALSE;
  END_IF;

  (* Feed until the high float; too long means no water is arriving. *)
  feed_timer(IN := step = 1, PT := FEED_LIMIT);
  IF step = 1 AND T2_HIGH THEN
    step := 2;
  ELSIF feed_timer.Q THEN
    alarm := TRUE;
  END_IF;

  (* Aerate for a set time. Water that already looks clear when settling starts means the
     sensor has failed: ignore it for this cycle, light the fault lamp and go on. *)
  aerate_timer(IN := step = 2, PT := AERATE_TIME);
  IF aerate_timer.Q THEN
    step := 3;
    ignore_sensor := TURBIDITY < CLEAR_NTU;
    IF ignore_sensor THEN
      sensor_fault := TRUE;
    END_IF;
  END_IF;

  (* Settle at least the minimum, then until the water is clear or the limit. *)
  settle_min_timer(IN := step = 3, PT := SETTLE_MIN);
  settle_limit_timer(IN := step = 3, PT := SETTLE_LIMIT);
  IF settle_limit_timer.Q
     OR (settle_min_timer.Q AND TURBIDITY < CLEAR_NTU AND NOT ignore_sensor) THEN
    step := 4;
  END_IF;

  (* Decant to the low float; too long means the level is not falling. *)
  decant_timer(IN := step = 4, PT := DECANT_LIMIT);
  IF step = 4 AND T2_LOW THEN
    step := 5;
  ELSIF decant_timer.Q THEN
    alarm := TRUE;
  END_IF;

  (* Drain the sludge for a set time, then repeat in auto or wait for START in manual. *)
  desludge_timer(IN := step = 5, PT := DESLUDGE_TIME);
  IF desludge_timer.Q THEN
    IF MODE_SEL THEN
      step := 1;
    ELSE
      step := 0;
    END_IF;
  END_IF;

  (* The overflow float raises the alarm. An alarm, STOP and the E-stop end the cycle. *)
  IF T2_OVERFLOW THEN
    alarm := TRUE;
  END_IF;
  IF alarm OR NOT STOP_PB OR NOT ESTOP THEN
    step := 0;
  END_IF;

  (* Every output keeps its own interlocks, whatever the step says. *)
  P1_FEED := step = 1 AND ESTOP AND NOT T1_LOW AND NOT T2_HIGH AND NOT T2_OVERFLOW;
  AIR_PUMP := step = 2 AND ESTOP;
  P2_DECANT := step = 4 AND ESTOP AND NOT T2_LOW AND NOT T3_HIGH;
  SLUDGE_VALVE := step = 5 AND ESTOP AND T2_LOW;
  LAMP_RUN := step <> 0;
  LAMP_FAULT := alarm OR sensor_fault;
  BUZZER := alarm;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : wastewater_control;
  END_RESOURCE
END_CONFIGURATION
