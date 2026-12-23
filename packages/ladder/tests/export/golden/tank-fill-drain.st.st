(*
  Tank fill and drain, version 3
  Draft — requires engineer review

  PASSED. 8 of 8 scenarios passed on the simulated plant Tank fill and drain.

  Program:  Version 3
  Compiler: strucpp 1.0.0

  The program starts after the empty line below this comment and is exactly the saved text. Its
  SHA-256 is 9247e8dd72842afadc0bce0d8a8959b3f49769a7f20c66115847c9d215644135.

  The I/O addresses are for the OpenPLC runtime. In CODESYS %QW0 and %QX0.0 are the same memory,
  and so are %IW0 and %IX0.0, so one variable would overwrite another. Change the addresses before
  you use this program there.
*)

(* Golden program for plants/tank-fill-drain: must pass every assertion and safety rule. *)
PROGRAM tank_control
  VAR
    START_PB AT %IX0.0 : BOOL;
    STOP_PB AT %IX0.1 : BOOL;
    ESTOP AT %IX0.2 : BOOL;       (* normally closed: TRUE when healthy, FALSE while pressed *)
    LS_HIGH AT %IX0.3 : BOOL;
    LS_LOW AT %IX0.4 : BOOL;
    LEVEL AT %IW0 : INT;          (* 0..10000 = 0..100 % *)
    INLET AT %QX0.0 : BOOL;
    DRAIN AT %QX0.1 : BOOL;
    ALARM AT %QX0.2 : BOOL;
    HMI_LEVEL AT %QW0 : INT;
    running : BOOL;
    filling : BOOL := TRUE;
    sensor_timer : TON;
  END_VAR
  (* The cycle runs from START until STOP, the E-stop or an alarm. *)
  IF NOT ESTOP OR STOP_PB THEN
    running := FALSE;
  ELSIF START_PB AND NOT ALARM THEN
    running := TRUE;
  END_IF;
  (* Fill to the high switch, drain to the low switch. *)
  IF LS_HIGH THEN
    filling := FALSE;
  ELSIF LS_LOW THEN
    filling := TRUE;
  END_IF;
  (* Alarms: transmitter backstop at 92 %, or a transmitter reading empty while the low
     switch says the tank is not. The alarm latches until STOP. *)
  sensor_timer(IN := running AND LEVEL < 500 AND NOT LS_LOW, PT := T#1s);
  IF LEVEL >= 9200 OR sensor_timer.Q THEN
    ALARM := TRUE;
  END_IF;
  IF STOP_PB THEN
    ALARM := FALSE;
  END_IF;
  IF ALARM THEN
    running := FALSE;
  END_IF;
  INLET := running AND filling AND NOT LS_HIGH AND LEVEL < 9200;
  DRAIN := running AND NOT filling AND NOT LS_LOW;
  HMI_LEVEL := LEVEL / 100;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : tank_control;
  END_RESOURCE
END_CONFIGURATION
