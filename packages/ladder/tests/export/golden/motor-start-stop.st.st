(*
  Motor start-stop, version 3
  Draft — requires engineer review

  PASSED. 8 of 8 scenarios passed on the simulated plant Motor start-stop.

  Program:  Version 3
  Compiler: strucpp 1.0.0

  The program starts after the empty line below this comment and is exactly the saved text. Its
  SHA-256 is 88d7f2dbb023cf119e276abbb3bf7f052ca7b389216e366aa7515959f33db3c8.

  The I/O addresses are for the OpenPLC runtime. In CODESYS %QW0 and %QX0.0 are the same memory,
  and so are %IW0 and %IX0.0, so one variable would overwrite another. Change the addresses before
  you use this program there.
*)

(* Golden program for plants/motor-start-stop: must pass every assertion and safety rule. *)
PROGRAM motor_control
  VAR
    START_PB AT %IX0.0 : BOOL;
    STOP_PB AT %IX0.1 : BOOL;
    ESTOP AT %IX0.2 : BOOL;
    RUN_FB AT %IX0.3 : BOOL;
    MOTOR AT %QX0.0 : BOOL;
    FAULT AT %QX0.1 : BOOL;
    fb_timer : TON;
  END_VAR
  (* Latch on START; STOP, the E-stop or a fault drop the motor. *)
  MOTOR := (START_PB OR MOTOR) AND NOT STOP_PB AND NOT ESTOP AND NOT FAULT;
  (* A running motor must confirm within 2 s; the fault latches until the E-stop resets it. *)
  fb_timer(IN := MOTOR AND NOT RUN_FB, PT := T#2s);
  FAULT := (fb_timer.Q OR FAULT) AND NOT ESTOP;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : motor_control;
  END_RESOURCE
END_CONFIGURATION
