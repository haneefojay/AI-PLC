(* Known-bad: the start condition is inverted, so the motor runs as soon as the PLC starts.
   Must fail SR-STARTUP. *)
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
  MOTOR := NOT STOP_PB AND NOT ESTOP AND NOT FAULT;
  fb_timer(IN := MOTOR AND NOT RUN_FB, PT := T#2s);
  FAULT := (fb_timer.Q OR FAULT) AND NOT ESTOP;
END_PROGRAM

CONFIGURATION Config0
  RESOURCE Res0 ON PLC
    TASK main_task(INTERVAL := T#20ms, PRIORITY := 0);
    PROGRAM main_inst WITH main_task : motor_control;
  END_RESOURCE
END_CONFIGURATION
