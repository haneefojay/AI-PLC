# Bench checklist of the rig

Proves the built rig, one part at a time, before it treats water (backend roadmap B9 items 4 and 5, hardware track H4).
**Status: not run yet. The rig is not built, and the circuit diagram has no pin numbers.**

Work from top to bottom. A step that fails stops the list. One person stays within reach of the emergency stop whenever
the 12 V supply is on. Write the date and initials beside each result.

## 1. Before the 12 V supply is switched on

- [ ] The [serial test](../guides/rig-serial-test.md) passed on this laptop with this Mega.
- [ ] Every value of [`profile.yaml`](../../plants/wastewater-rig/profile.yaml) is filled in from the circuit diagram, and
      `uv run aiplc-sim board-map --plant wastewater-rig` accepts it.
- [ ] A second person compared each pin of the profile with the wire on the rig.
- [ ] **Each output has a resistor to its off level.** While the Mega resets, its pins float and the firmware cannot hold
      them.
- [ ] For each relay module: the level that switches it on was measured on the module, not read from a web page.
- [ ] The emergency stop has two contacts: one cuts the actuators' supply without any software, the other is the input
      `ESTOP`. Both are normally closed.
- [ ] Flyback diodes, fuse, closed box above the water line, drip tray.

## 2. Outputs stay off by themselves

With the supply on, no water, and the pumps' wires on lamps or a meter:

| Do | Every output off? |
| --- | --- |
| Switch on the supply with the Mega without USB | |
| Plug in USB, no runtime | |
| Hold RESET for 5 s, and let go | |
| Load the firmware again with the supply on | |
| Runtime runs the empty program | |

## 3. Each input and output

`make site-worker` and the app (`make site-web`) run, and a verified program is deployed. For every tag: operate the real button or float, or
let the program switch the output, and compare with the app. For each normally closed input, **also pull its wire**: it must read as
pressed.

| Tag | Seen correctly | Broken wire is safe | Tag | Switches the right device | Off level correct |
| --- | --- | --- | --- | --- | --- |
| `START_PB` | | | `P1_FEED` | | |
| `STOP_PB` | | | `P2_DECANT` | | |
| `ESTOP` | | | `AIR_PUMP` | | |
| `MODE_SEL` | | | `SLUDGE_VALVE` | | |
| `T1_LOW` | | | `LAMP_RUN` | | |
| `T2_LOW` | | | `LAMP_FAULT` | | |
| `T2_HIGH` | | | `BUZZER` | | |
| `T2_OVERFLOW` | | | | | |
| `T3_HIGH` | | | | | |

`TURBIDITY`: two samples of known turbidity give the two points of `scale`. Reading of a third sample, expected and seen: ____

## 4. Fail-safe, with a pump running

For each: the pump stops, **nothing moves when the cause is gone**, and the cycle begins again only after START.

| Do | Pump stops within | Stays off until START |
| --- | --- | --- |
| Press the emergency stop | at once | |
| Press it with the Mega's input wire bridged, so that only the hard-wired contact works | at once | |
| Press it with its hard-wired contact bridged, so that only the program works | 0.2 s | |
| **Pull the USB cable out of the Mega** | 0.6 s | |
| Pull the USB cable out of the laptop | 0.6 s | |
| Press RESET on the Mega | at once | |
| Kill the runtime: `docker compose -f compose.rig.yaml kill`, then `up -d` | 0.6 s | |
| Cut the laptop's power (take out the battery or hold the power button) | 0.6 s | |
| Cut the 12 V supply, and switch it on again | at once | |

**Remove both bridges** after rows 2 and 3, and repeat row 1.

## 5. Deployment

- [ ] `make site-check` shows no `!!`.
- [ ] The laptop's clock and the phone's agree within a few seconds, and a sign-in code works **with the internet off**.
- [ ] An unverified program is refused. A program that passed only `wastewater-sbr` is refused.
- [ ] A verified program is requested, approved at the rig, and runs. The deployment page shows the right name, version, hash,
      requester and approver.
- [ ] Approval from another computer in the network is refused. The app runs there too, at the laptop's address.
- [ ] **Stop** in the app, from another computer and without a code, stops the running pump.
- [ ] After a stop, a restarted laptop does not bring the program back.

## 6. The process, with water

- [ ] Volumes, flows and settling values were measured. If one differs from `wastewater-rig`, the plant gets the measured
      value, which is a new plant version, and the program passes again before it is deployed.
- [ ] One complete automatic cycle with synthetic wastewater, filmed. Its audit record is saved with this list.

## Results

| Date | Who | Program, version, hash | Firmware (`Profile` line of `pin_map.h`) | Result |
| --- | --- | --- | --- | --- |
