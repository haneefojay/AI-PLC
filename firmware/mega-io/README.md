# Arduino Mega I/O firmware

Firmware that turns an Arduino Mega 2560 into the Modbus RTU I/O board of the soft PLC on
the wastewater treatment rig (ADR-0004). Phase B9 with hardware track H3.

Whether this is our own small Modbus RTU slave sketch or OpenPLC's Mega firmware is decided
during the B1 spike and B9. The tag-to-pin map is generated from, or checked against, the rig's
hardware profile so it always matches the plant's I/O map.
