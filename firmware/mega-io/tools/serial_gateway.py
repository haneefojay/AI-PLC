"""Modbus TCP to the I/O board's USB port, for a Docker that cannot see the port.

    py -m pip install pyserial
    py serial_gateway.py COM3

The runtime then uses AIPLC_SITE_BOARD_LINK=tcp:host.docker.internal:1502. This file runs alone, on
Windows, macOS or Linux, and needs only Python 3.10 and pyserial.

It passes requests on and answers back, and **never sends anything of its own**: when the runtime is
silent, the board hears nothing and switches everything off (docs/specs/deploy-protocol.md
section 7). For the same reason it repeats nothing, and a late answer is thrown away.
"""

from __future__ import annotations

import argparse
import contextlib
import socket
import struct
import sys
import time

import serial  # pyserial

HEADER = struct.Struct(">HHHB")
ANSWER_SECONDS = 0.4  # the runtime itself waits 0.5 s
MAX_PDU = 253


def crc(data: bytes) -> bytes:
    value = 0xFFFF
    for byte in data:
        value ^= byte
        for _ in range(8):
            value = (value >> 1) ^ 0xA001 if value & 1 else value >> 1
    return struct.pack("<H", value)


def ask_board(port: serial.Serial, unit: int, request: bytes) -> bytes | None:
    """One request and its answer without address and checksum, or None when there is none."""
    port.reset_input_buffer()
    frame = bytes([unit]) + request
    port.write(frame + crc(frame))
    deadline = time.monotonic() + ANSWER_SECONDS
    answer = b""
    size = 5  # the shortest answer: an exception
    while len(answer) < size:
        if time.monotonic() > deadline:
            return None
        answer += port.read(size - len(answer))
        if len(answer) >= 3 and not answer[1] & 0x80:
            size = 5 + answer[2] if answer[1] <= 4 else 8
    if crc(answer[:-2]) != answer[-2:] or answer[0] != unit or answer[1] & 0x7F != request[0]:
        return None
    return answer[1:-2]


def read_exactly(client: socket.socket, size: int) -> bytes:
    data = b""
    while len(data) < size:
        part = client.recv(size - len(data))
        if not part:
            raise ConnectionError("closed")
        data += part
    return data


def serve(client: socket.socket, port: serial.Serial) -> None:
    while True:
        transaction, protocol, length, unit = HEADER.unpack(read_exactly(client, HEADER.size))
        if protocol != 0 or not 2 <= length <= MAX_PDU + 1:
            return
        answer = ask_board(port, unit, read_exactly(client, length - 1))
        if answer is None:
            print("The board did not answer.", flush=True)
            continue  # the runtime waits, and decides what to do
        client.sendall(HEADER.pack(transaction, 0, len(answer) + 1, unit) + answer)


def main() -> int:
    parser = argparse.ArgumentParser(description="Modbus TCP to the I/O board's USB port.")
    parser.add_argument("port", help="COM3, or /dev/ttyACM0")
    parser.add_argument("--baud", type=int, default=115200)
    parser.add_argument("--host", default="127.0.0.1", help="who may connect: this computer only")
    parser.add_argument("--tcp-port", type=int, default=1502)
    args = parser.parse_args()
    with socket.create_server((args.host, args.tcp_port), backlog=1) as server:
        server.settimeout(1.0)  # so that Ctrl+C works on Windows
        print(f"Listening on {args.host}:{server.getsockname()[1]} for {args.port}.", flush=True)
        while True:
            try:
                # Opened once and kept open: opening the port resets a Mega.
                with serial.Serial(args.port, args.baud, timeout=0.05, write_timeout=1) as port:
                    print(f"{args.port} is open.", flush=True)
                    while True:
                        try:
                            client, _ = server.accept()
                        except TimeoutError:
                            continue
                        with client:
                            client.settimeout(10)
                            client.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                            with contextlib.suppress(ConnectionError, TimeoutError):
                                serve(client, port)
            except serial.SerialException as error:
                print(f"{args.port}: {error}. Trying again.", file=sys.stderr, flush=True)
                time.sleep(1)


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        raise SystemExit(0) from None
