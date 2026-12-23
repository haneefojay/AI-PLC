(*
  Motor start-stop, version 3
  Draft — requires engineer review

  PASSED. 8 of 8 scenarios passed on the simulated plant Motor start-stop.

  Program:  Version 3
  Compiler: strucpp 1.0.0

  Written in ladder and exported as Structured Text, which is what was compiled and run. The
  ladder itself is not in this file. Each rung's id and comment stand above its statements.

  The program starts after the empty line below this comment and is exactly the saved text. Its
  SHA-256 is 87e75f50ed9e5612f2546440023e554670667381b050e7cecf3a3a9630b31204.

  The I/O addresses are for the OpenPLC runtime. In CODESYS %QW0 and %QX0.0 are the same memory,
  and so are %IW0 and %IX0.0, so one variable would overwrite another. Change the addresses before
  you use this program there.
*)

(* Compiled from the ladder model motor_control (ladder.v1). *)
PROGRAM motor_control
  VAR
    START_PB AT %IX0.0 : BOOL;  (* Start pushbutton (normally open) *)
    STOP_PB AT %IX0.1 : BOOL;  (* Stop pushbutton (normally open) *)
    ESTOP AT %IX0.2 : BOOL;  (* Emergency stop, true while pressed *)
    RUN_FB AT %IX0.3 : BOOL;  (* Contactor auxiliary contact (motor running) *)
    MOTOR AT %QX0.0 : BOOL;  (* Motor contactor *)
    FAULT AT %QX0.1 : BOOL;  (* Fault lamp *)
    FEEDBACK_TMR : TON;
  END_VAR

  (* run_motor: Latch on START; STOP, the E-stop or a fault drop the motor. *)
  MOTOR := (START_PB OR MOTOR) AND NOT STOP_PB AND NOT ESTOP AND NOT FAULT;

  (* feedback_time: A running motor must confirm within 2 s. *)
  FEEDBACK_TMR(IN := MOTOR AND NOT RUN_FB, PT := T#2000ms);

  (* fault_latch: The fault latches until the E-stop resets it. *)
  FAULT := (FEEDBACK_TMR.Q OR FAULT) AND NOT ESTOP;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : motor_control;
  END_RESOURCE
END_CONFIGURATION
