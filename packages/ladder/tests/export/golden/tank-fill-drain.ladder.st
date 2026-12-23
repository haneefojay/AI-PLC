(*
  Tank fill and drain, version 3
  Draft — requires engineer review

  PASSED. 8 of 8 scenarios passed on the simulated plant Tank fill and drain.

  Program:  Version 3
  Compiler: strucpp 1.0.0

  Written in ladder and exported as Structured Text, which is what was compiled and run. The
  ladder itself is not in this file. Each rung's id and comment stand above its statements.

  The program starts after the empty line below this comment and is exactly the saved text. Its
  SHA-256 is a60d5272a70e89dbcb5a31f5d4018d9b462fe8daa346eb9ace44f323d6f54da5.

  The I/O addresses are for the OpenPLC runtime. In CODESYS %QW0 and %QX0.0 are the same memory,
  and so are %IW0 and %IX0.0, so one variable would overwrite another. Change the addresses before
  you use this program there.
*)

(* Compiled from the ladder model tank_control (ladder.v1). *)
PROGRAM tank_control
  VAR
    START_PB AT %IX0.0 : BOOL;  (* Start pushbutton (normally open) *)
    STOP_PB AT %IX0.1 : BOOL;  (* Stop pushbutton, also resets the alarm *)
    ESTOP AT %IX0.2 : BOOL;  (* Emergency stop (normally closed), false while pressed *)
    LS_HIGH AT %IX0.3 : BOOL;  (* High level switch (80 %) *)
    LS_LOW AT %IX0.4 : BOOL;  (* Low level switch (10 %) *)
    LEVEL AT %IW0 : INT;  (* Level transmitter *)
    INLET AT %QX0.0 : BOOL;  (* Inlet valve solenoid *)
    DRAIN AT %QX0.1 : BOOL;  (* Drain pump contactor *)
    ALARM AT %QX0.2 : BOOL;  (* Alarm lamp *)
    HMI_LEVEL AT %QW0 : INT;  (* Level in whole percent for the panel display *)
    RUNNING : BOOL;  (* The fill and drain cycle is running *)
    FILLING : BOOL := TRUE;  (* TRUE while filling, FALSE while draining *)
    SENSOR_TMR : TON;
  END_VAR

  (* start_cycle: START begins the cycle unless the alarm is on. *)
  IF START_PB AND NOT ALARM THEN
    RUNNING := TRUE;
  END_IF;

  (* stop_cycle: STOP or the E-stop (normally closed) ends the cycle. *)
  IF STOP_PB OR NOT ESTOP THEN
    RUNNING := FALSE;
  END_IF;

  (* start_filling: Fill again once the tank is at the low switch. *)
  IF LS_LOW AND NOT LS_HIGH THEN
    FILLING := TRUE;
  END_IF;

  (* stop_filling: The high switch ends the fill. *)
  IF LS_HIGH THEN
    FILLING := FALSE;
  END_IF;

  (* sensor_check: The transmitter reads empty while the low switch says the tank is not. *)
  SENSOR_TMR(IN := RUNNING AND LEVEL < 500 AND NOT LS_LOW, PT := T#1000ms);

  (* raise_alarm: Alarm at 92 % or when the transmitter has failed. *)
  IF LEVEL >= 9200 OR SENSOR_TMR.Q THEN
    ALARM := TRUE;
  END_IF;

  (* clear_alarm: STOP resets the alarm. *)
  IF STOP_PB THEN
    ALARM := FALSE;
  END_IF;

  (* alarm_stops: The alarm ends the cycle. *)
  IF ALARM THEN
    RUNNING := FALSE;
  END_IF;

  (* inlet_valve: Open the inlet while filling, below the high switch and 92 %. *)
  INLET := RUNNING AND FILLING AND NOT LS_HIGH AND LEVEL < 9200;

  (* drain_pump: Pump out while draining, above the low switch. *)
  DRAIN := RUNNING AND NOT FILLING AND NOT LS_LOW;

  (* panel_level: Level in whole percent for the panel. *)
  HMI_LEVEL := LEVEL / 100;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : tank_control;
  END_RESOURCE
END_CONFIGURATION
