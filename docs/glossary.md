# Glossary

| Term | Meaning |
| --- | --- |
| **PLC** | Programmable logic controller: an industrial computer that reads inputs, runs a control program cyclically and sets outputs. |
| **Scan cycle** | One PLC execution cycle: read inputs, execute the program, write outputs. |
| **IEC 61131-3** | The international standard for PLC programming languages, including Ladder Diagram (LD) and Structured Text (ST). |
| **Structured Text (ST)** | IEC 61131-3 textual language, similar to Pascal. The compiled, exported and deployed artifact in this project. |
| **Ladder Diagram (LD)** | IEC 61131-3 graphical language modelled on relay circuits: rungs between two power rails. |
| **Rung** | One line of ladder logic: conditions (contacts) on the left, actions (coils, blocks) on the right. |
| **Contact (NO / NC)** | Ladder condition that passes power when a tag is true (normally open) or false (normally closed). |
| **Coil (normal / set / reset)** | Ladder output that writes a tag; set and reset coils latch and unlatch it. |
| **TON / TOF / TP** | Standard timers: on-delay, off-delay, pulse. |
| **CTU / CTD** | Standard counters: count up, count down. |
| **Tag** | A named PLC variable, such as `START_PB` or `P1_FEED`. |
| **Address** | Location of a tag in PLC memory: `%IX0.0` (digital input), `%QX0.1` (digital output), `%IW0` (analog input word). |
| **Interlock** | A condition that prevents an action when it would be unsafe or wrong, for example "P1 never runs while T2 is full". |
| **Latching** | Keeping an output on after the triggering input is released (seal-in), until a stop condition resets it. |
| **E-stop** | Emergency stop. On the reference rig it is hardwired to cut actuator power and also signals the PLC. |
| **Fail-safe** | Designed so that a failure (broken wire, power loss) results in a safe state. |
| **I/O spec** | The structured specification of inputs, outputs, timers, sequence and interlocks that the user confirms before generation. |
| **Plant / plant model** | The process being controlled; in simulation, a model of it that reacts to PLC outputs and produces sensor inputs. |
| **Reference plant** | A hand-built plant model with known-good ("golden") and known-bad programs, used for validation and the benchmark. |
| **Assertion** | A pass/fail rule evaluated on a simulation trace, such as "ESTOP switches off every output within one scan". |
| **Fault injection** | Deliberately introducing a failure in simulation: a stuck sensor, a jammed actuator, an E-stop mid-cycle. |
| **Trace** | Time series of every input, output and plant state recorded during a simulation run. |
| **Verification level** | How strongly a program was checked: specification checks, closed-loop simulation, or reference plant (ADR-0008). |
| **Modbus (TCP / RTU)** | Industrial protocol used between the PLC runtime and its I/O; TCP over a network, RTU over serial or USB. |
| **OpenPLC** | Open-source IEC 61131-3 toolchain: Editor, STruC++ compiler and Runtime. |
| **STruC++** | OpenPLC's compiler from Structured Text to C++, with a built-in ST unit-test runner. |
| **Soft PLC** | A PLC runtime running on a general-purpose computer instead of dedicated hardware. |
| **PLCopen XML (TC6)** | Standard XML exchange format for IEC 61131-3 projects, importable into vendor tools. |
| **CODESYS** | Widely used IEC 61131-3 development environment, used here to check exported programs import cleanly. |
| **SBR** | Sequencing batch reactor: a treatment process that fills, aerates, settles and decants in one tank in a timed cycle. |
| **Turbidity** | Cloudiness of water, measured in NTU; used on the rig to decide when settling is complete. |
| **Organisation admin** | A customer with the `admin` role inside their own organisation (`organizations.v1`). Manages that organisation only. |
| **Platform staff** | The Zoralogic team members who operate the product, with a platform role (`support` or `administrator`) granted from the server's command line ([ADR-0018](adr/0018-platform-administration.md)). Not the same as an organisation admin. |
| **Admin console** | The staff-only screens under `/admin` (F13) and the `admin.v1` API (B13). Shows metadata across every organisation, never customer content. |
| **Suspension** | A staff action that blocks an account (every session ended, sign-in refused) or an organisation (no new work started in it) until reactivated. |
| **Beta invitation** | A single-use registration link bound to one email address, valid for seven days. It grants no organisation membership. The user still verifies their address. |
| **Support-led MFA reset** | Recovery started by a platform administrator. The user confirms by email and password, then has 24 hours to cancel before the authenticator, recovery codes and sessions are revoked. |
| **HMI** | Human-machine interface; ISA-101 describes high-performance HMI design principles used in this project's UI. |
