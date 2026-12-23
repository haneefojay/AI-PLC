#include "board_core.h"

namespace board {

namespace {

const uint8_t READ_COILS = 1;
const uint8_t READ_INPUTS = 2;
const uint8_t READ_REGISTERS = 4;
const uint8_t WRITE_COIL = 5;
const uint8_t WRITE_COILS = 15;

const uint8_t ILLEGAL_FUNCTION = 1;
const uint8_t ILLEGAL_ADDRESS = 2;
const uint8_t ILLEGAL_VALUE = 3;

const uint16_t MAX_READ_BITS = 2000;
const uint16_t MAX_READ_REGISTERS = 125;
const uint16_t MAX_WRITE_BITS = 1968;

uint16_t word_at(const uint8_t *data) { return (uint16_t)((data[0] << 8) | data[1]); }

uint16_t refuse(uint8_t function, uint8_t code, uint8_t *answer) {
  answer[0] = function | 0x80;
  answer[1] = code;
  return 2;
}

bool bit_at(const uint8_t *bits, uint16_t index) { return (bits[index / 8] >> (index % 8)) & 1; }

void set_bit(uint8_t *bits, uint16_t index, bool value) {
  if (value) {
    bits[index / 8] |= (uint8_t)(1 << (index % 8));
  } else {
    bits[index / 8] &= (uint8_t)~(1 << (index % 8));
  }
}

bool within(uint16_t address, uint16_t start, uint16_t count) {
  return address >= start && address - start < count;
}

template <typename Point>
uint16_t table_size(const Point *points, uint8_t count) {
  uint16_t size = 0;
  for (uint8_t i = 0; i < count; i++) {
    if (points[i].address >= size) size = points[i].address + 1;
  }
  return size;
}

template <typename Point>
bool addresses_fit(const Point *points, uint8_t count, uint8_t limit) {
  for (uint8_t i = 0; i < count; i++) {
    if (points[i].address >= limit) return false;
    for (uint8_t j = 0; j < i; j++) {
      if (points[j].address == points[i].address) return false;
    }
  }
  return true;
}

// 0 and 1 carry the serial link. The Mega has the pins 0 to 69.
bool is_usable(uint8_t pin) { return pin >= 2 && pin <= 69; }

uint8_t pin_at(const Map &map, uint16_t index) {
  if (index < map.input_count) return map.inputs[index].pin;
  index -= map.input_count;
  if (index < map.register_count) return map.registers[index].pin;
  return map.outputs[index - map.register_count].pin;
}

}  // namespace

uint16_t crc16(const uint8_t *data, uint16_t length) {
  uint16_t crc = 0xFFFF;
  for (uint16_t i = 0; i < length; i++) {
    crc ^= data[i];
    for (uint8_t bit = 0; bit < 8; bit++) {
      crc = (crc & 1) ? (uint16_t)((crc >> 1) ^ 0xA001) : (uint16_t)(crc >> 1);
    }
  }
  return crc;
}

bool map_is_complete(const Map &map) {
  if (map.slave_id < 1 || map.slave_id > 247) return false;
  if (map.watchdog_ms < 200 || map.watchdog_ms > 2000) return false;
  if (map.output_count == 0) return false;
  if (!addresses_fit(map.inputs, map.input_count, MAX_BITS)) return false;
  if (!addresses_fit(map.outputs, map.output_count, MAX_BITS)) return false;
  if (!addresses_fit(map.registers, map.register_count, MAX_REGISTERS)) return false;
  // Without an E-stop that reads 0 when it is pressed, the zeros would tell the program nothing.
  bool estop = false;
  for (uint8_t i = 0; i < map.input_count; i++) {
    const InputPoint &point = map.inputs[i];
    if (point.true_level != LEVEL_LOW && point.true_level != LEVEL_HIGH) return false;
    if (point.pull_up != PULL_UP_OFF && point.pull_up != PULL_UP_ON) return false;
    if (point.estop && !point.normally_closed) return false;
    estop = estop || point.estop;
  }
  if (!estop) return false;
  for (uint8_t i = 0; i < map.output_count; i++) {
    const Level level = map.outputs[i].on_level;
    if (level != LEVEL_LOW && level != LEVEL_HIGH) return false;
  }
  for (uint8_t i = 0; i < map.register_count; i++) {
    if (map.registers[i].adc_min >= map.registers[i].adc_max) return false;
  }
  if (map.no_pins) return true;
  const uint16_t count = (uint16_t)map.input_count + map.register_count + map.output_count;
  for (uint16_t i = 0; i < count; i++) {
    if (!is_usable(pin_at(map, i))) return false;
    for (uint16_t j = 0; j < i; j++) {
      if (pin_at(map, i) == pin_at(map, j)) return false;
    }
  }
  return true;
}

bool Board::begin(uint32_t now) {
  if (!map_is_complete(map_)) return false;
  for (uint8_t i = 0; i < map_.output_count; i++) {
    const OutputPoint &point = map_.outputs[i];
    set_output(point, false);  // the level first, so the pin is never on, not for a moment
    pins_.make_output(point.pin);
    set_output(point, false);
  }
  for (uint8_t i = 0; i < map_.input_count; i++) {
    pins_.make_input(map_.inputs[i].pin, map_.inputs[i].pull_up == PULL_UP_ON);
  }
  for (uint8_t i = 0; i < map_.register_count; i++) {
    pins_.make_input(map_.registers[i].pin, false);
  }
  last_byte_ = now;
  started_ = true;
  return true;
}

void Board::set_output(const OutputPoint &point, bool on) {
  pins_.write(point.pin, on == (point.on_level == LEVEL_HIGH));
}

void Board::latch() {
  for (uint8_t i = 0; i < map_.output_count; i++) set_output(map_.outputs[i], false);
  for (uint8_t i = 0; i < sizeof(coils_); i++) coils_[i] = 0;
  released_ = false;
  reading_zeros_ = false;
}

void Board::check_silence(uint32_t now) {
  if (released_ && now - last_command_ > map_.watchdog_ms) latch();
}

bool Board::read_input(const InputPoint &point) {
  return pins_.read(point.pin) == (point.true_level == LEVEL_HIGH);
}

uint16_t Board::read_register(const RegisterPoint &point) {
  const int32_t reading = (int32_t)pins_.read_analog(point.pin) - point.adc_min;
  const int32_t span = (int32_t)point.adc_max - point.adc_min;
  const int32_t rise = point.value_max - point.value_min;
  // At most 1023 * 32767, which fits.
  int32_t value = point.value_min + reading * rise / span;
  if (value < 0) value = 0;  // the range that plants are simulated with
  if (value > REGISTER_MAX) value = REGISTER_MAX;
  return (uint16_t)value;
}

void Board::saw_zeros(uint16_t start, uint16_t count, uint32_t now) {
  for (uint8_t i = 0; i < map_.input_count; i++) {
    if (map_.inputs[i].estop && !within(map_.inputs[i].address, start, count)) return;
  }
  if (!reading_zeros_ || now - zeros_last_ > ZEROS_PAUSE_MS) zeros_since_ = now;
  reading_zeros_ = true;
  zeros_last_ = now;
}

void Board::command(uint16_t start, uint16_t count, const uint8_t *bits, uint32_t now) {
  bool every_output = true;
  bool actuator_on = false;
  for (uint8_t i = 0; i < map_.output_count; i++) {
    const OutputPoint &point = map_.outputs[i];
    if (!within(point.address, start, count)) {
      every_output = false;
    } else if (point.actuator && bit_at(bits, point.address - start)) {
      actuator_on = true;
    }
  }
  if (!released_) {
    const bool zeros_seen = reading_zeros_ && now - zeros_last_ <= ZEROS_PAUSE_MS &&
                            zeros_last_ - zeros_since_ >= ZEROS_MS;
    if (!every_output || actuator_on || !zeros_seen) return;
    released_ = true;
  }
  if (every_output) last_command_ = now;
  for (uint8_t i = 0; i < map_.output_count; i++) {
    const OutputPoint &point = map_.outputs[i];
    if (!within(point.address, start, count)) continue;
    const bool on = bit_at(bits, point.address - start);
    set_bit(coils_, point.address, on);
    set_output(point, on);
  }
}

uint16_t Board::handle(const uint8_t *request, uint16_t length, uint8_t *answer, uint32_t now) {
  if (!started_ || length == 0) return 0;
  check_silence(now);  // before the command: it must not hide that the master was silent
  const uint8_t function = request[0];
  uint16_t size;
  uint16_t limit;
  switch (function) {
    case READ_COILS:
    case WRITE_COIL:
    case WRITE_COILS:
      size = table_size(map_.outputs, map_.output_count);
      limit = function == READ_COILS ? MAX_READ_BITS : MAX_WRITE_BITS;
      break;
    case READ_INPUTS:
      size = table_size(map_.inputs, map_.input_count);
      limit = MAX_READ_BITS;
      break;
    case READ_REGISTERS:
      size = table_size(map_.registers, map_.register_count);
      limit = MAX_READ_REGISTERS;
      break;
    default:
      return refuse(function, ILLEGAL_FUNCTION, answer);
  }
  if (length < 5) return refuse(function, ILLEGAL_VALUE, answer);
  const uint16_t start = word_at(request + 1);
  const uint16_t value = word_at(request + 3);
  const uint16_t count = function == WRITE_COIL ? 1 : value;
  uint8_t single = 0;
  const uint8_t *bits = &single;
  if (count < 1 || count > limit) return refuse(function, ILLEGAL_VALUE, answer);
  if (function == WRITE_COIL) {
    if (length != 5 || (value != 0xFF00 && value != 0)) {
      return refuse(function, ILLEGAL_VALUE, answer);
    }
    single = value ? 1 : 0;
  } else if (function == WRITE_COILS) {
    const uint16_t bytes = (count + 7) / 8;
    if (length < 6 || request[5] != bytes || length != 6 + bytes) {
      return refuse(function, ILLEGAL_VALUE, answer);
    }
    bits = request + 6;
  } else if (length != 5) {
    return refuse(function, ILLEGAL_VALUE, answer);
  }
  if ((uint32_t)start + count > size) return refuse(function, ILLEGAL_ADDRESS, answer);

  answer[0] = function;
  if (function == WRITE_COIL || function == WRITE_COILS) {
    command(start, count, bits, now);
    for (uint8_t i = 1; i < 5; i++) answer[i] = request[i];
    return 5;
  }
  const uint16_t bytes = function == READ_REGISTERS ? count * 2 : (count + 7) / 8;
  answer[1] = (uint8_t)bytes;
  for (uint16_t i = 0; i < bytes; i++) answer[2 + i] = 0;
  if (!released_) {
    if (function == READ_INPUTS) saw_zeros(start, count, now);
    return 2 + bytes;
  }
  if (function == READ_COILS) {
    for (uint16_t i = 0; i < count; i++) set_bit(answer + 2, i, bit_at(coils_, start + i));
  } else if (function == READ_INPUTS) {
    for (uint8_t i = 0; i < map_.input_count; i++) {
      const InputPoint &point = map_.inputs[i];
      if (within(point.address, start, count)) {
        set_bit(answer + 2, point.address - start, read_input(point));
      }
    }
  } else {
    for (uint8_t i = 0; i < map_.register_count; i++) {
      const RegisterPoint &point = map_.registers[i];
      if (!within(point.address, start, count)) continue;
      const uint16_t reading = read_register(point);
      answer[2 + 2 * (point.address - start)] = (uint8_t)(reading >> 8);
      answer[3 + 2 * (point.address - start)] = (uint8_t)reading;
    }
  }
  return 2 + bytes;
}

uint16_t Board::finish_frame(uint32_t now) {
  const uint16_t length = in_length_;
  in_length_ = 0;
  if (length < 4) return 0;
  // The checksum is sent low byte first.
  if (crc16(in_, length - 2) != (uint16_t)(in_[length - 2] | (in_[length - 1] << 8))) {
    skipping_ = true;
    return 0;
  }
  if (in_[0] != map_.slave_id) return 0;
  const uint16_t size = handle(in_ + 1, length - 3, out_ + 1, now);
  if (size == 0) return 0;
  out_[0] = map_.slave_id;
  const uint16_t crc = crc16(out_, size + 1);
  out_[size + 1] = (uint8_t)crc;
  out_[size + 2] = (uint8_t)(crc >> 8);
  return size + 3;
}

uint16_t Board::receive(uint8_t byte, uint32_t now) {
  if (!started_) return 0;
  if (now - last_byte_ > FRAME_PAUSE_MS) {
    in_length_ = 0;
    skipping_ = false;
  }
  last_byte_ = now;
  if (skipping_) return 0;
  in_[in_length_++] = byte;
  if (in_length_ < 2) return 0;
  const uint8_t function = in_[1];
  uint16_t expected = 0;  // only a pause shows where the frame of another function ends
  if ((function >= 1 && function <= 6)) {
    expected = 8;
  } else if (function == WRITE_COILS) {
    if (in_length_ < 7) return 0;
    expected = 9 + in_[6];
  }
  if (expected > MAX_FRAME || (in_length_ == MAX_FRAME && expected != MAX_FRAME)) {
    in_length_ = 0;
    skipping_ = true;
    return 0;
  }
  return in_length_ == expected ? finish_frame(now) : 0;
}

uint16_t Board::poll(uint32_t now) {
  if (!started_) return 0;
  check_silence(now);
  if (in_length_ == 0 || now - last_byte_ <= FRAME_PAUSE_MS) return 0;
  const uint16_t size = finish_frame(now);
  skipping_ = false;  // the line has been quiet
  return size;
}

}  // namespace board
