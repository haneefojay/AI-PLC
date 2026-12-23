#!/usr/bin/env sh
# Compile the I/O board's firmware for the Arduino Mega 2560, without an Arduino IDE.
#   ./scripts/firmware-build.sh <output directory> [pin map header]
#
# Needs: apt install gcc-avr avr-libc arduino-core-avr. Without a pin map it uses the one that
# `aiplc-sim board-map` wrote. It uploads nothing (docs/guides/rig-serial-test.md does).
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
out=${1:?usage: firmware-build.sh <output directory> [pin map header]}
map=${2:-$root/firmware/mega-io/src/pin_map.h}
arduino=${ARDUINO_AVR_DIR:-/usr/share/arduino/hardware/arduino/avr}

if [ ! -f "$map" ]; then
  echo "There is no pin map at $map. Make one with: uv run aiplc-sim board-map" >&2
  exit 1
fi

mkdir -p "$out/sketch/src" "$out/core"
cp "$root/firmware/mega-io/src/board_core.h" "$root/firmware/mega-io/src/board_core.cpp" "$out/sketch/src/"
cp "$map" "$out/sketch/src/pin_map.h"
{ echo '#include <Arduino.h>'; cat "$root/firmware/mega-io/mega-io.ino"; } > "$out/sketch/mega-io.cpp"

flags="-mmcu=atmega2560 -DF_CPU=16000000L -DARDUINO=10819 -DARDUINO_AVR_MEGA2560 -DARDUINO_ARCH_AVR
  -Os -ffunction-sections -fdata-sections -I$arduino/cores/arduino -I$arduino/variants/mega"
cxx="-std=gnu++11 -fno-exceptions -fno-threadsafe-statics"

# shellcheck disable=SC2086 # the flags are words
for file in "$arduino"/cores/arduino/*.c "$arduino"/cores/arduino/*.S; do
  avr-gcc $flags -w -c "$file" -o "$out/core/$(basename "$file").o"
done
# shellcheck disable=SC2086
for file in "$arduino"/cores/arduino/*.cpp; do
  avr-g++ $flags $cxx -w -c "$file" -o "$out/core/$(basename "$file").o"
done
# shellcheck disable=SC2086
for file in "$out/sketch/mega-io.cpp" "$out/sketch/src/board_core.cpp"; do
  avr-g++ $flags $cxx -Wall -Wextra -Werror -c "$file" -o "$out/$(basename "$file").o"
done
avr-gcc -mmcu=atmega2560 -Os -Wl,--gc-sections -o "$out/mega-io.elf" \
  "$out/mega-io.cpp.o" "$out/board_core.cpp.o" "$out"/core/*.o -lm
avr-objcopy -O ihex -R .eeprom "$out/mega-io.elf" "$out/mega-io.hex"
avr-size "$out/mega-io.elf"
