// The I/O board of the rig: an Arduino Mega 2560 as a Modbus RTU slave over USB.
// The logic is in src/board_core.cpp. This file only connects it to the Mega.

#include <avr/wdt.h>

#if !__has_include("src/pin_map.h")
#error "There is no pin map. Make one with: uv run aiplc-sim board-map (firmware/mega-io/README.md)"
#endif

#include "src/board_core.h"
#include "src/pin_map.h"

#if BOARD_NO_PINS
// For testing the serial link before anything is wired: touches no pin.
class MegaPins : public board::Pins {
 public:
  void make_input(uint8_t, bool) override {}
  void make_output(uint8_t) override {}
  void write(uint8_t, bool) override {}
  // Every button is at rest: a normally closed one reads closed.
  bool read(uint8_t pin) override {
    for (uint8_t i = 0; i < BOARD_MAP.input_count; i++) {
      if (BOARD_MAP.inputs[i].pin == pin) return BOARD_MAP.inputs[i].normally_closed;
    }
    return false;
  }
  uint16_t read_analog(uint8_t) override { return 0; }
};
#else
class MegaPins : public board::Pins {
 public:
  void make_input(uint8_t pin, bool pull_up) override { pinMode(pin, pull_up ? INPUT_PULLUP : INPUT); }
  void make_output(uint8_t pin) override { pinMode(pin, OUTPUT); }
  void write(uint8_t pin, bool high) override { digitalWrite(pin, high ? HIGH : LOW); }
  bool read(uint8_t pin) override { return digitalRead(pin) == HIGH; }
  uint16_t read_analog(uint8_t pin) override { return (uint16_t)analogRead(pin); }
};
#endif

// The Mega's own lamp says how the board is: on is released, slow blinking is the safe state, fast
// blinking is a pin map with a blank. It stays dark when a tag uses its pin.
static bool lamp_is_free() {
  if (BOARD_NO_PINS) return true;
  for (uint8_t i = 0; i < BOARD_MAP.input_count; i++) {
    if (BOARD_MAP.inputs[i].pin == LED_BUILTIN) return false;
  }
  for (uint8_t i = 0; i < BOARD_MAP.output_count; i++) {
    if (BOARD_MAP.outputs[i].pin == LED_BUILTIN) return false;
  }
  return true;
}

static MegaPins pins;
static board::Board io_board(BOARD_MAP, pins);
static bool lamp = false;

static void show(uint32_t now) {
  if (!lamp) return;
  bool on = io_board.released();
  if (!on) on = (now / (io_board.started() ? 500 : 100)) % 2;
  digitalWrite(LED_BUILTIN, on ? HIGH : LOW);
}

void setup() {
  MCUSR = 0;
  wdt_disable();
  // The outputs come first: nothing before this line may take time.
  const bool complete = io_board.begin(millis());
  if (complete) {
    lamp = lamp_is_free();
    Serial.begin(BOARD_BAUD, SERIAL_8N1);
  } else {
    lamp = BOARD_NO_PINS;  // a wrong map: no pin is safe to touch, not even the lamp's
  }
  if (lamp) pinMode(LED_BUILTIN, OUTPUT);
  // If the program below ever hangs, the board resets, and a reset switches everything off.
  wdt_enable(WDTO_250MS);
}

void loop() {
  wdt_reset();
  const uint32_t now = millis();
  uint16_t size = io_board.poll(now);
  while (size == 0 && Serial.available() > 0) size = io_board.receive((uint8_t)Serial.read(), now);
  if (size > 0) Serial.write(io_board.answer(), size);
  show(now);
}
