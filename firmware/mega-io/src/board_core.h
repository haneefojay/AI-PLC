// The I/O board's logic: Modbus slave, safe state and polarity (docs/specs/deploy-protocol.md
// section 7). No Arduino code here: the Mega runs this file, and the simulated board runs the same
// file on a PC. Every clock value is in milliseconds and may wrap around.
#pragma once

#include <stddef.h>
#include <stdint.h>

namespace board {

const uint8_t MAX_BITS = 64;
const uint8_t MAX_REGISTERS = 32;
const uint16_t MAX_FRAME = 256;
// The largest value of an INT that the plant format allows.
const int32_t REGISTER_MAX = 32767;
// How long the program must have read the zeros before the board may leave its safe state.
const uint16_t ZEROS_MS = 500;
// A pause between two reads of the E-stop that starts that time again.
const uint16_t ZEROS_PAUSE_MS = 250;
// A pause inside a frame that ends it. Longer than the standard's 1.75 ms: USB sends bytes in
// packets, so a good frame can have pauses of a few milliseconds.
const uint8_t FRAME_PAUSE_MS = 20;

// Zero is "nobody has said": a map with a zero is refused, never guessed.
enum Level : uint8_t { LEVEL_BLANK = 0, LEVEL_LOW = 1, LEVEL_HIGH = 2 };
enum PullUp : uint8_t { PULL_UP_BLANK = 0, PULL_UP_OFF = 1, PULL_UP_ON = 2 };

struct InputPoint {
  uint8_t address;
  uint8_t pin;
  Level true_level;
  PullUp pull_up;
  bool estop;
  bool normally_closed;
};

struct RegisterPoint {
  uint8_t address;
  uint8_t pin;
  int16_t adc_min, adc_max;
  int32_t value_min, value_max;
};

struct OutputPoint {
  uint8_t address;
  uint8_t pin;
  Level on_level;
  bool actuator;
};

struct Map {
  const InputPoint *inputs;
  uint8_t input_count;
  const RegisterPoint *registers;
  uint8_t register_count;
  const OutputPoint *outputs;
  uint8_t output_count;
  uint8_t slave_id;
  uint16_t watchdog_ms;
  // The map of a board without pins (the simulated board, the serial test).
  bool no_pins;
};

// True when every value is known and no pin is used twice.
bool map_is_complete(const Map &map);

class Pins {
 public:
  virtual void make_input(uint8_t pin, bool pull_up) = 0;
  virtual void make_output(uint8_t pin) = 0;
  virtual void write(uint8_t pin, bool high) = 0;
  virtual bool read(uint8_t pin) = 0;
  virtual uint16_t read_analog(uint8_t pin) = 0;

 protected:
  ~Pins() {}
};

class Board {
 public:
  Board(const Map &map, Pins &pins) : map_(map), pins_(pins) {}

  // Switches every output off, then makes the pins outputs. False when the map is not complete:
  // then no pin is touched and nothing is ever answered.
  bool begin(uint32_t now);

  // Call as often as possible: it switches off when the master is silent, and answers a frame
  // whose length only a pause shows. Returns the length of an answer in ``answer()``, or 0.
  uint16_t poll(uint32_t now);

  // One byte of a Modbus RTU frame. Returns the length of an answer in ``answer()``, or 0.
  uint16_t receive(uint8_t byte, uint32_t now);
  const uint8_t *answer() const { return out_; }

  // One request without address and checksum, as in Modbus TCP. Returns the length of the answer.
  uint16_t handle(const uint8_t *request, uint16_t length, uint8_t *answer, uint32_t now);

  bool started() const { return started_; }
  bool released() const { return released_; }

 private:
  void check_silence(uint32_t now);
  void latch();
  void set_output(const OutputPoint &point, bool on);
  bool read_input(const InputPoint &point);
  uint16_t read_register(const RegisterPoint &point);
  void saw_zeros(uint16_t start, uint16_t count, uint32_t now);
  void command(uint16_t start, uint16_t count, const uint8_t *bits, uint32_t now);
  uint16_t finish_frame(uint32_t now);

  const Map &map_;
  Pins &pins_;
  bool started_ = false;
  bool released_ = false;
  // Latched: whether the master is reading zeros, since when, and when it last did.
  bool reading_zeros_ = false;
  uint32_t zeros_since_ = 0;
  uint32_t zeros_last_ = 0;
  uint32_t last_command_ = 0;
  uint8_t coils_[MAX_BITS / 8] = {0};
  uint8_t in_[MAX_FRAME];
  uint8_t out_[MAX_FRAME];
  uint16_t in_length_ = 0;
  // After a broken frame: ignore everything until the line has been quiet.
  bool skipping_ = false;
  uint32_t last_byte_ = 0;
};

uint16_t crc16(const uint8_t *data, uint16_t length);

}  // namespace board
