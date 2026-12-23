# Arduino Mega I/O firmware

Turns an Arduino Mega 2560 into the I/O board of the wastewater rig: a Modbus RTU slave over USB, with the soft PLC as
its master ([ADR-0004](../../docs/adr/0004-plants-as-modbus-slaves.md)). What it must do, and why, is in the
[deployment protocol, section 7](../../docs/specs/deploy-protocol.md). In short:

- Every output is off after power-up and reset, and 500 ms after the last valid command.
- After that, nothing moves until the program has seen the emergency stop pressed and START is pressed again.
- Pins, levels and pull-ups come from the [target profile](../../plants/wastewater-rig/profile.yaml). A blank one stops
  the build. **No pin is ever guessed**: today all of them are blank, because there is no circuit diagram yet.

| File | What it is |
| --- | --- |
| `mega-io.ino` | Connects the logic to the Mega: pins, USB, the lamp, the watchdog |
| `src/board_core.*` | The logic. Plain C++, so the simulated board on the PC runs the same file |
| `src/pin_map.h` | Made from the profile by `aiplc-sim board-map`. Never edited, never committed |
| `host/host_board.cpp` | The logic as a library for the simulated board |
| `tools/serial_gateway.py` | Modbus TCP to USB, when Docker cannot see the port |

## Loading it

```sh
uv run aiplc-sim board-map --plant wastewater-rig            # refuses while a value is blank
uv run aiplc-sim board-map --plant wastewater-rig --no-pins  # for the serial test: touches no pin
```

Then open the folder `firmware/mega-io` in the Arduino IDE, choose **Arduino Mega or Mega 2560** and the port, and upload.
Make the map again whenever the profile changes. The first upload on the rig follows the
[bench checklist](../../docs/evaluation/rig-bench-checklist.md); the test without wires is the
[serial test](../../docs/guides/rig-serial-test.md).

**The lamp on the board:** on = released, slow blinking = safe state, fast blinking = the pin map was refused (serial
test build only). It stays dark when a tag uses pin 13, and when a real map was refused.

## Checking it without a Mega

```sh
uv run pytest packages/simulator/tests/test_board.py packages/simulator/tests/test_simulated_board.py
uv run aiplc-sim board --plant wastewater-rig     # the simulated board with its plant, on port 5020
./scripts/firmware-build.sh /tmp/mega-io          # needs gcc-avr, avr-libc and arduino-core-avr
```

## Known limits

- **During a reset and about 1 to 2 s after it, the firmware does not run and every pin is an input.** Nothing in this
  folder can hold an output off then. The circuit must do it: a resistor from each output to its off level.
- Old Mega boot loaders do not switch off the watchdog. Such a board, once its watchdog has fired, resets again and again
  until the power is cut. Every output stays in the state that the resistors give it.
