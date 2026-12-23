(*
  Wastewater treatment (SBR), version 3
  Draft — requires engineer review

  PASSED. 8 of 8 scenarios passed on the simulated plant Wastewater treatment (SBR).

  Program:  Version 3
  Compiler: strucpp 1.0.0

  Written in ladder and exported as Structured Text, which is what was compiled and run. The
  ladder itself is not in this file. Each rung's id and comment stand above its statements.

  The program starts after the empty line below this comment and is exactly the saved text. Its
  SHA-256 is 9f2854197f18fc32d0b9b764ff5258d3104c4c495b79e2a38311132169998a74.

  The I/O addresses are for the OpenPLC runtime. In CODESYS %QW0 and %QX0.0 are the same memory,
  and so are %IW0 and %IX0.0, so one variable would overwrite another. Change the addresses before
  you use this program there.
*)

(* Compiled from the ladder model wastewater_control (ladder.v1). *)
PROGRAM wastewater_control
  VAR
    START_PB AT %IX0.0 : BOOL;  (* Start pushbutton (normally open) *)
    STOP_PB AT %IX0.1 : BOOL;  (* Stop pushbutton (normally closed), false while pressed *)
    ESTOP AT %IX0.2 : BOOL;  (* Emergency stop (normally closed), false while pressed *)
    MODE_SEL AT %IX0.3 : BOOL;  (* Mode selector, true in auto and false in manual *)
    T1_LOW AT %IX0.4 : BOOL;  (* Feed tank low float, true when T1 is low *)
    T2_LOW AT %IX0.5 : BOOL;  (* Reactor low float, true when T2 is low *)
    T2_HIGH AT %IX0.6 : BOOL;  (* Reactor high float, true when T2 is high *)
    T2_OVERFLOW AT %IX0.7 : BOOL;  (* Reactor overflow float, true when T2 is about to overflow *)
    T3_HIGH AT %IX1.0 : BOOL;  (* Treated tank high float, true when T3 is high *)
    TURBIDITY AT %IW0 : INT;  (* Turbidity of the water in T2 (provisional scale, raw value = NTU) *)
    P1_FEED AT %QX0.0 : BOOL;  (* Feed pump, T1 to T2 *)
    P2_DECANT AT %QX0.1 : BOOL;  (* Decant pump, T2 through the filter to T3 *)
    AIR_PUMP AT %QX0.2 : BOOL;  (* Air pump, aerates T2 *)
    SLUDGE_VALVE AT %QX0.3 : BOOL;  (* Sludge drain valve (normally closed) *)
    LAMP_RUN AT %QX0.4 : BOOL;  (* Run lamp *)
    LAMP_FAULT AT %QX0.5 : BOOL;  (* Fault lamp *)
    BUZZER AT %QX0.6 : BOOL;  (* Alarm buzzer *)
    STEP_FEED : BOOL;  (* T2 is being fed *)
    STEP_AERATE : BOOL;  (* T2 is being aerated *)
    STEP_SETTLE : BOOL;  (* T2 is settling *)
    STEP_DECANT : BOOL;  (* T2 is being decanted *)
    STEP_DESLUDGE : BOOL;  (* The sludge is being drained *)
    ALARM : BOOL;  (* Stops the cycle until STOP *)
    SENSOR_FAULT : BOOL;  (* Lights the fault lamp until STOP; the cycle goes on *)
    IGNORE_SENSOR : BOOL;  (* This cycle settles by time only *)
    FEED_LIMIT : TON;
    AERATE_TIME : TON;
    SETTLE_MIN : TON;
    SETTLE_LIMIT : TON;
    DECANT_LIMIT : TON;
    DESLUDGE_TIME : TON;
  END_VAR

  (* start_cycle: START begins a cycle when the plant is idle and no alarm is on. *)
  IF START_PB
    AND NOT STEP_FEED
    AND NOT STEP_AERATE
    AND NOT STEP_SETTLE
    AND NOT STEP_DECANT
    AND NOT STEP_DESLUDGE
    AND NOT ALARM THEN
    STEP_FEED := TRUE;
  END_IF;

  (* acknowledge: STOP (normally closed) acknowledges the alarm and the sensor fault. *)
  IF NOT STOP_PB THEN
    ALARM := FALSE;
    SENSOR_FAULT := FALSE;
  END_IF;

  (* feed_late: T2 must reach its high float within 9 s. *)
  FEED_LIMIT(IN := STEP_FEED AND NOT T2_HIGH, PT := T#9000ms);
  IF FEED_LIMIT.Q THEN
    ALARM := TRUE;
  END_IF;

  (* fed: The high float ends the feed. *)
  IF STEP_FEED AND T2_HIGH THEN
    STEP_FEED := FALSE;
    STEP_AERATE := TRUE;
  END_IF;

  (* aerated: Aerate for 3 s, then settle. The sensor gets a new chance in each cycle. *)
  AERATE_TIME(IN := STEP_AERATE, PT := T#3000ms);
  IF AERATE_TIME.Q THEN
    STEP_AERATE := FALSE;
    STEP_SETTLE := TRUE;
    IGNORE_SENSOR := FALSE;
  END_IF;

  (* sensor_check: Clear water before it has settled means a failed sensor: ignore it in this cycle. *)
  IF AERATE_TIME.Q AND TURBIDITY < 50 THEN
    IGNORE_SENSOR := TRUE;
    SENSOR_FAULT := TRUE;
  END_IF;

  (* settle_minimum: Settling never ends before 2 s. *)
  SETTLE_MIN(IN := STEP_SETTLE, PT := T#2000ms);

  (* settle_limit: Settling never lasts longer than 6 s. *)
  SETTLE_LIMIT(IN := STEP_SETTLE, PT := T#6000ms);

  (* settled: The limit, or clear water after the minimum time, ends settling. *)
  IF STEP_SETTLE
    AND (SETTLE_LIMIT.Q OR (SETTLE_MIN.Q AND TURBIDITY < 50 AND NOT IGNORE_SENSOR)) THEN
    STEP_SETTLE := FALSE;
    STEP_DECANT := TRUE;
  END_IF;

  (* decant_late: T2 must reach its low float within 8 s. *)
  DECANT_LIMIT(IN := STEP_DECANT AND NOT T2_LOW, PT := T#8000ms);
  IF DECANT_LIMIT.Q THEN
    ALARM := TRUE;
  END_IF;

  (* decanted: The low float ends the decant. *)
  IF STEP_DECANT AND T2_LOW THEN
    STEP_DECANT := FALSE;
    STEP_DESLUDGE := TRUE;
  END_IF;

  (* desludged: Drain the sludge for 1.5 s; the cycle is then complete. *)
  DESLUDGE_TIME(IN := STEP_DESLUDGE, PT := T#1500ms);
  IF DESLUDGE_TIME.Q THEN
    STEP_DESLUDGE := FALSE;
  END_IF;

  (* repeat_in_auto: Auto feeds again at once. Manual waits for START. *)
  IF DESLUDGE_TIME.Q AND MODE_SEL THEN
    STEP_FEED := TRUE;
  END_IF;

  (* overflow_alarm: The overflow float raises the alarm. *)
  IF T2_OVERFLOW THEN
    ALARM := TRUE;
  END_IF;

  (* end_cycle: An alarm, STOP or the E-stop (both normally closed) ends the cycle. *)
  IF ALARM OR NOT STOP_PB OR NOT ESTOP THEN
    STEP_FEED := FALSE;
    STEP_AERATE := FALSE;
    STEP_SETTLE := FALSE;
    STEP_DECANT := FALSE;
    STEP_DESLUDGE := FALSE;
  END_IF;

  (* feed_pump: Feed while T1 is not low and T2 is not high. *)
  P1_FEED := STEP_FEED AND ESTOP AND NOT T1_LOW AND NOT T2_HIGH AND NOT T2_OVERFLOW;

  (* air_pump: Aerate. *)
  AIR_PUMP := STEP_AERATE AND ESTOP;

  (* decant_pump: Decant while T2 is not low and T3 is not high. *)
  P2_DECANT := STEP_DECANT AND ESTOP AND NOT T2_LOW AND NOT T3_HIGH;

  (* sludge_valve: Open the sludge valve only with T2 at its low float. *)
  SLUDGE_VALVE := STEP_DESLUDGE AND ESTOP AND T2_LOW;

  (* run_lamp: A cycle is running. *)
  LAMP_RUN := STEP_FEED OR STEP_AERATE OR STEP_SETTLE OR STEP_DECANT OR STEP_DESLUDGE;

  (* fault_lamp: Alarm or failed turbidity sensor. *)
  LAMP_FAULT := ALARM OR SENSOR_FAULT;

  (* buzzer: The buzzer sounds with the alarm. *)
  BUZZER := ALARM;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : wastewater_control;
  END_RESOURCE
END_CONFIGURATION
