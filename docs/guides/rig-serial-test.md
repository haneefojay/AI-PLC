# Serial test: the Mega and the PLC runtime on Windows 11

Tests one thing: does the runtime in Docker reach an Arduino Mega over USB, without a loss? Do it as soon as there is a
Mega, **before anything is wired**. It takes about 30 minutes.

**Needs:** a laptop with Windows 11, Docker Desktop with the WSL 2 backend, a WSL 2 distribution (Ubuntu) with the
repository set up in it ([development guide](development.md)), the Arduino IDE on Windows, an Arduino Mega 2560 and its USB
cable. **Nothing is connected to the Mega's pins.**

Commands marked **PS** run in Windows PowerShell. All others run in WSL, in the repository.

> **Status:** written before there was a Mega. Everything up to the USB port was tried with the runtime and a simulated
> board on a serial line, and the firmware on an emulated Mega. Steps 3 to 6 on Windows were **not**. Write what differs
> in the [results](#results).

## 1. Make the firmware without pins

```sh
uv run aiplc-sim board-map --plant wastewater-rig --no-pins
```

This build touches no pin except the Mega's own lamp and reads every button as not pressed.

## 2. Load it

1. Plug in the Mega. **PS** `explorer \\wsl$` shows the WSL files; copy the repository's folder `firmware/mega-io` to
   Windows.
2. Open `mega-io.ino` in the Arduino IDE. Choose **Arduino Mega or Mega 2560** and the COM port, and press **Upload**.
3. The lamp on the board blinks slowly, once a second: it runs, and it is in its safe state.
4. **Close the Arduino IDE.** An open serial monitor holds the port.

## 3. Give the USB port to WSL

Install [usbipd-win](https://github.com/dorssel/usbipd-win) once, then share the Mega. `usbipd list` shows its bus id; use it
in place of `2-3`.

```powershell
winget install usbipd               # once
usbipd list
usbipd bind --busid 2-3             # once, in PowerShell as administrator
usbipd attach --wsl --busid 2-3     # each time the Mega was plugged in; keep a WSL window open
```

In WSL, find the port:

```sh
ls -l /dev/ttyACM* /dev/ttyUSB*     # an original Mega is ttyACM0, most copies are ttyUSB0
```

No port? Run `wsl --update` and `wsl --shutdown` (**PS**), and attach again. Still none: WSL has no driver for the USB chip of
this board. Go to the [fallback](#fallback-the-gateway).

## 4. Start the runtime with the port

In `.env`:

```sh
AIPLC_SITE_ID=lab-rig
AIPLC_SITE_WEB_SECRET=<openssl rand -hex 32>
AIPLC_SITE_RUNTIME_PASSWORD=<openssl rand -hex 16>
AIPLC_SITE_BOARD_LINK=rtu:/dev/ttyRIG
```

```sh
make services migrate plc-certs compiler-image
RIG_SERIAL_PORT=/dev/ttyACM0 docker compose -f compose.rig.yaml up -d --wait
make site-check
```

`make site-check` must show `ok Runtime` and `ok Compiler`. "error gathering device information" means that Docker does not see
the port: go to the [fallback](#fallback-the-gateway).

## 5. The test

```sh
make site-link-test                       # watches for one minute
make site-link-test SECONDS_LONG=600      # then for ten
```

It loads a small program without outputs, watches the link, and clears the runtime afterwards. The lamp on the board
stays on while the link is up. **Pass:** `ok  The link held for 600 s without a loss.`

Then test the fail-safe, with a test of 120 s running:

| Do | Expect |
| --- | --- |
| Stop the runtime: `docker compose -f compose.rig.yaml stop` | The lamp blinks within one second. The test ends with an error |
| Start it again, start the test, press RESET on the Mega | The lamp blinks, then stays on again. The test counts one loss |
| Pull the USB cable and plug it in again. Attach it again (step 3) and restart the runtime (step 4) | The link comes back. Note whether the restart was needed |

## 6. The reset problem

**Look for this first if the board never answers, or answers and is lost again and again.** Opening the USB port resets a
Mega. The runtime closes and opens the port after a failed request. If its first request arrives while the Mega still
starts, that request fails, the port is opened again, and the Mega is reset again. The lamp shows it: it never gets past
its first blinks.

Try the cures in this order, and write down which one worked:

1. In WSL, before the runtime starts: `stty -F /dev/ttyACM0 -hupcl`. It is lost when the Mega is unplugged.
2. A 10 µF capacitor from RESET (+) to GND (−). It stops every reset from USB, **and so every upload**: take it out to load
   firmware. For the rig this is the lasting cure.

## Fallback: the gateway

Windows keeps the port, and a small program passes the requests on. It never sends anything of its own, so the board
still switches everything off when the runtime is silent.

1. **PS** `usbipd detach --busid 2-3`, if it was attached.
2. **PS** `py -m pip install pyserial`, then in the copied folder `py tools\serial_gateway.py COM3`, with the Mega's COM port.
3. In `.env`: `AIPLC_SITE_BOARD_LINK=tcp:host.docker.internal:1502`.
4. `docker compose -f compose.rig.yaml up -d --wait` without `RIG_SERIAL_PORT`, then step 5.

The gateway opens the port once and keeps it open, so the reset problem does not repeat. When the cable was pulled, it
opens the port again by itself. It is one more program that must run on the rig's laptop, so prefer the direct port if both
work.

## Results

| | |
| --- | --- |
| Date, laptop, Windows and WSL version | |
| Mega (original or copy, USB chip) | |
| Direct port or gateway | |
| 600 s without a loss | |
| Reset problem seen, and its cure | |
| Runtime stopped, RESET pressed, cable pulled | |
