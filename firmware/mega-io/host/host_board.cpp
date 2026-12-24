// The board's logic as a C library: the simulated board (packages/simulator, board.py) loads it.
#include "../src/board_core.h"

using namespace board;

namespace {

typedef void (*WriteOutput)(uint8_t pin, bool high);
typedef void (*MakePin)(uint8_t pin, bool output, bool pull_up);
typedef int (*ReadPin)(uint8_t pin, bool analog);

class HostPins : public Pins {
 public:
  WriteOutput write_output;
  MakePin make_pin;
  ReadPin read_pin;

  void make_input(uint8_t pin, bool pull_up) override { make_pin(pin, false, pull_up); }
  void make_output(uint8_t pin) override { make_pin(pin, true, false); }
  void write(uint8_t pin, bool high) override { write_output(pin, high); }
  bool read(uint8_t pin) override { return read_pin(pin, false) != 0; }
  uint16_t read_analog(uint8_t pin) override { return (uint16_t)read_pin(pin, true); }
};

struct HostBoard {
  InputPoint inputs[192];
  RegisterPoint registers[192];
  OutputPoint outputs[192];
  Map map;
  HostPins pins;
  Board *board;
};

}  // namespace

extern "C" {

HostBoard *board_new(uint8_t slave_id, uint16_t watchdog_ms, bool no_pins, WriteOutput write_output,
                     MakePin make_pin, ReadPin read_pin) {
  HostBoard *host = new HostBoard();
  host->pins.write_output = write_output;
  host->pins.make_pin = make_pin;
  host->pins.read_pin = read_pin;
  host->map = Map{host->inputs, 0, host->registers, 0,       host->outputs,
                  0,            slave_id, watchdog_ms, no_pins};
  host->board = nullptr;
  return host;
}

void board_add_input(HostBoard *host, uint8_t address, uint8_t pin, uint8_t true_level,
                     uint8_t pull_up, bool estop, bool normally_closed) {
  host->inputs[host->map.input_count++] =
      InputPoint{address, pin, (Level)true_level, (PullUp)pull_up, estop, normally_closed};
}

void board_add_register(HostBoard *host, uint8_t address, uint8_t pin, int16_t adc_min,
                        int16_t adc_max, int32_t value_min, int32_t value_max) {
  host->registers[host->map.register_count++] =
      RegisterPoint{address, pin, adc_min, adc_max, value_min, value_max};
}

void board_add_output(HostBoard *host, uint8_t address, uint8_t pin, uint8_t on_level,
                      bool actuator) {
  host->outputs[host->map.output_count++] = OutputPoint{address, pin, (Level)on_level, actuator};
}

// Power on, or reset.
bool board_begin(HostBoard *host, uint32_t now) {
  delete host->board;
  host->board = new Board(host->map, host->pins);
  return host->board->begin(now);
}

uint16_t board_poll(HostBoard *host, uint32_t now) { return host->board->poll(now); }
uint16_t board_receive(HostBoard *host, uint8_t byte, uint32_t now) {
  return host->board->receive(byte, now);
}
const uint8_t *board_answer(HostBoard *host) { return host->board->answer(); }
uint16_t board_handle(HostBoard *host, const uint8_t *request, uint16_t length, uint8_t *answer,
                      uint32_t now) {
  return host->board->handle(request, length, answer, now);
}
bool board_released(HostBoard *host) { return host->board->released(); }
void board_free(HostBoard *host) {
  delete host->board;
  delete host;
}

}  // extern "C"
