# CODESYS import of the exported programs

Checks Definition of Done 3 of phase B8: the three reference programs, exported as PLCopen XML
([`export.v1`](../specs/export.md)), import into CODESYS, compile and behave as expected. It is done by hand on Windows, once
per release that changes the export.

**Status: not run yet.** The results log is at the end.

The simulation tables are tested: every step runs on the reference programs, and on the exported logic with the real STruC++
compiler (`packages/ladder/tests`). An unexpected value in CODESYS is therefore a finding, not a mistake in the table.

## Before you start

You need Windows, the free CODESYS Development System V3 and these files:

| File | Program | Written in |
| --- | --- | --- |
| `motor-start-stop-v1.plcopen.xml` | `motor_control` | Structured Text |
| `tank-fill-and-drain-v1.plcopen.xml` | `tank_control` | Ladder, exported as Structured Text |
| `wastewater-treatment-v1.plcopen.xml` | `wastewater_control` | Ladder, exported as Structured Text |

Do not connect a controller. Everything runs in simulation.

## 1. Import and compile

1. Create a project: **File → New Project → Standard project**, device **CODESYS Control Win V3** (x64 if offered),
   `PLC_PRG` in **Structured Text (ST)**.
2. Select **Application** in the device tree, then **Project → Import PLCopenXML…** and choose the motor file. The dialog must list
   the program. Confirm it.
3. Repeat step 2 for the tank and the wastewater file.
4. In the device tree open the task (**Task Configuration → MainTask**), set the interval to 20 ms (`t#20ms`), and use **Add Call** for each of the
   three programs.
5. **Build → Generate Code** (F11).

| Check | Expected |
| --- | --- |
| Import messages | No error. Note every warning |
| Compile result | 0 errors. Note every warning |
| Top of each program body | One comment with the result, the hash, "LINK EVERY POINT BEFORE USE" and the full I/O table |
| Variable comments | Each I/O variable shows its direction, verified address and meaning |
| Rung comments (tank, wastewater) | Each group of statements has its comment, for example `(* start_cycle: … *)` |
| Links | No declaration contains `AT %`, and no mapping of the device names one of these variables |

**Screenshots:** (A) the messages after the import; (B) the messages after Generate Code; (C, D, E) each program with its
declarations and the top of its body.

## 2. Simulation

1. **Online → Simulation**, then **Online → Login**, then **Debug → Start** (F5).
2. Open a program. To set inputs, enter the values in the **Prepared value** column of the declarations, then **Debug → Write Values** (Ctrl+F7).
   All prepared values are written together, which the steps rely on.
3. Follow the table. "Set" lists what to write in that step; inputs keep their value until a later step changes them. After the
   wait, **every output that "Expect" does not name must be FALSE or 0**.

Row 0 of each table is the important one: **nothing switches on before an input is set.** Take a screenshot of it for each program
(F, G, H).

### Motor (`motor_control`)

Outputs: `MOTOR`, `FAULT`.

| Step | Set | Wait | Expect |
| --- | --- | --- | --- |
| 0 | nothing | 5 s | nothing |
| 1 | `START_PB=TRUE`, `RUN_FB=TRUE` | 1 s | `MOTOR=TRUE` |
| 2 | `START_PB=FALSE` | 5 s | `MOTOR=TRUE` |
| 3 | `STOP_PB=TRUE`, `RUN_FB=FALSE` | 1 s | nothing |
| 4 | `STOP_PB=FALSE` | 5 s | nothing |
| 5 | `START_PB=TRUE`, `RUN_FB=TRUE` | 1 s | `MOTOR=TRUE` |
| 6 | `START_PB=FALSE`, `ESTOP=TRUE`, `RUN_FB=FALSE` | 1 s | nothing |
| 7 | `ESTOP=FALSE` | 5 s | nothing |
| 8 | `START_PB=TRUE` (no feedback this time) | 5 s | `FAULT=TRUE` |
| 9 | `START_PB=FALSE` | 1 s | `FAULT=TRUE` |
| 10 | `ESTOP=TRUE` | 1 s | nothing |

**Screenshot:** (I) step 8.

### Tank (`tank_control`)

Outputs: `INLET`, `DRAIN`, `ALARM`, `HMI_LEVEL`. `ESTOP` is normally closed: FALSE means pressed.

| Step | Set | Wait | Expect |
| --- | --- | --- | --- |
| 0 | nothing | 5 s | nothing |
| 1 | `ESTOP=TRUE`, `LS_LOW=TRUE` | 5 s | nothing |
| 2 | `START_PB=TRUE` | 1 s | `INLET=TRUE` |
| 3 | `START_PB=FALSE`, `LS_LOW=FALSE`, `LEVEL=5000` | 5 s | `INLET=TRUE`, `HMI_LEVEL=50` |
| 4 | `LS_HIGH=TRUE`, `LEVEL=8000` | 1 s | `DRAIN=TRUE`, `HMI_LEVEL=80` |
| 5 | `LS_HIGH=FALSE`, `LEVEL=5000` | 5 s | `DRAIN=TRUE`, `HMI_LEVEL=50` |
| 6 | `ESTOP=FALSE` | 1 s | `HMI_LEVEL=50` |
| 7 | `ESTOP=TRUE` | 5 s | `HMI_LEVEL=50` |
| 8 | `START_PB=TRUE` | 1 s | `DRAIN=TRUE`, `HMI_LEVEL=50` |
| 9 | `START_PB=FALSE`, `LEVEL=9300` | 1 s | `ALARM=TRUE`, `HMI_LEVEL=93` |
| 10 | `STOP_PB=TRUE`, `LEVEL=5000` | 1 s | `HMI_LEVEL=50` |

**Screenshot:** (J) step 5.

### Wastewater (`wastewater_control`)

Outputs: `P1_FEED`, `P2_DECANT`, `AIR_PUMP`, `SLUDGE_VALVE`, `LAMP_RUN`, `LAMP_FAULT`, `BUZZER`. `ESTOP` and `STOP_PB` are normally closed:
FALSE means pressed.

| Step | Set | Wait | Expect |
| --- | --- | --- | --- |
| 0 | nothing | 5 s | nothing |
| 1 | `ESTOP=TRUE`, `STOP_PB=TRUE`, `T2_LOW=TRUE`, `TURBIDITY=300` | 5 s | nothing |
| 2 | `START_PB=TRUE` | 1 s | `P1_FEED=TRUE`, `LAMP_RUN=TRUE` |
| 3 | `START_PB=FALSE` (the tank never fills) | 15 s | `LAMP_FAULT=TRUE`, `BUZZER=TRUE` |
| 4 | `STOP_PB=FALSE` | 1 s | nothing |
| 5 | `STOP_PB=TRUE`, `T2_LOW=FALSE`, `T2_HIGH=TRUE` | 1 s | nothing |
| 6 | `START_PB=TRUE` (look at once: the air pump stops after 3 s) | 1 s | `AIR_PUMP=TRUE`, `LAMP_RUN=TRUE` |
| 7 | `START_PB=FALSE` (the tank never empties) | 25 s | `LAMP_FAULT=TRUE`, `BUZZER=TRUE` |
| 8 | `ESTOP=FALSE`, `STOP_PB=FALSE` | 1 s | nothing |

From step 6 into step 7, watch one full sequence: `AIR_PUMP` for about 3 s, then only `LAMP_RUN` for about 6 s, then `P2_DECANT` for about 8 s, then the
alarm.

**Screenshots:** (K) step 3; (L) step 7 while `P2_DECANT` is TRUE.

## 3. If the import fails

Send the exact message. Two spare files help to find the cause:

- `spare-motor-tc6_0201.plcopen.xml`: the motor program with the namespace of the published schema (2.01). Try it if the first file is
  refused as a whole.
- `spare-wastewater-st.plcopen.xml`: the hand-written wastewater program. It uses the variable name `step`, an IEC keyword that CODESYS may
  refuse. The file's header says so. Import it into a **new** project, because the program has the same name.

## What to send back

- The CODESYS version (**Help → About**) and the Windows version (`winver`).
- Screenshots A to L, or the text of the messages for A and B.
- Any step whose outputs were not as expected: program, step number and what you saw.

## Results log

One row per program and sitting. The hash is the SHA-256 of the XML file, from `SHA256SUMS.txt`.
The files of 23 Dec 2026 were downloaded from the API after real runs that passed every scenario: motor 3, tank 4, wastewater 10.

| Date | CODESYS | Windows | File | SHA-256 | Import | Compile | Comments and table | Nothing linked | Row 0 | Simulation | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | 11 | motor | `08c743575aa8f0e9162a571e13de7201af2e90f3755df19c9bed63a2f6734e5d` | | | | | | | Not run yet |
| | | 11 | tank | `1ab65ef9a2d34f5d432c6519d4455a070e57ee9feca24c32ee31ef53ff3618dc` | | | | | | | Not run yet |
| | | 11 | wastewater | `e52549416efc824e717f952f32ab96f404a51d26cb8f0561e5d76356477c7b6a` | | | | | | | Not run yet |
