# Spike B1: driving OpenPLC Runtime v4 from our code

- **Date:** 2026-12-17 · **Phase:** B1 · **Outcome:** both questions answered **yes**
- **Settles:** [ADR-0003](../adr/0003-strucpp-and-openplc-runtime.md) (validated),
  [ADR-0004](../adr/0004-plants-as-modbus-slaves.md) (accepted)
- **Environment:** Ubuntu 24.04 container, Docker 29.9.3 (cgroup v1), 4 CPUs, 15 GB RAM

## Questions

1. Can our backend compile Structured Text with STruC++, package it the way the runtime
   accepts, upload it, start it and observe it, with no OpenPLC Editor involved?
2. Can Runtime v4 poll an **external** Modbus TCP slave (the simulator, later the rig's I/O
   board), and with which address mapping?

## Versions

| Component | Pin |
| --- | --- |
| STruC++ | `v1.0.0`: npm tarball `strucpp-1.0.0.tgz`, SHA-256 `b1bfa85a534a9c1c4b80dc261997160371cf84b328d82dbd715ab11e7fe66fba`. This is the version OpenPLC Editor pins (`binary-versions.json`) |
| OpenPLC Runtime | `ghcr.io/autonomy-logic/openplc-runtime:v4.4.1@sha256:01190a7eb7409c4ac874d9cc91b469c85c7de94f2fa53aadf3ba403111849095` (`latest` had the same digest on the day) |
| Upstream sources read | runtime `fe0ccce` (tag v4.4.1), STruC++ `1c148d1`, OpenPLC Editor `e478124` |

## Findings

### 1. Compilation

- STruC++ is a Node.js package. The editor drives it through its **library API**, `compile()`,
  not the CLI. The library returns structured diagnostics, including line, column, end of span,
  severity, an optional code and the message. It also returns the full artefact set the runtime
  needs (`generated.hpp`, one `.cpp` per POU plus `configuration.cpp`, `generated_debug.cpp`,
  `debug-map.json`).
- The CLI prints gcc-style diagnostics on **stderr**, warnings included:
  `program.st:6:8: error: Undeclared variable 'X'`. That is useful for humans. For machines, the
  library's structured errors are better, so the sandbox driver (`infra/images/strucpp/driver.mjs`)
  uses the library and also keeps the compiler's own formatted text.
- Errors at end of file have no location (the CLI prints `NaN:NaN`). The contract reports
  `line: null` and does not guess.
- The IEC standard libraries (`TON`, `CTU`, …) must be passed in explicitly
  (`discoverStlibs(findBundledLibsDir())`), as the CLI does.
- A compile in the sandbox container (start included) takes about **1.8 s**.
- STruC++'s ST unit-test runner works in the sandbox (g++ in the image, executable tmpfs).
  A three-test file runs in about **8 s**. Test names must be single-quoted (`TEST 'name'`); double quotes
  are a parse error in v1.0.0.

### 2. The upload package

OpenPLC Editor's `compose-runtime-v4-bundle.ts` is upstream's own "single source of truth for
the upload zip contract". The ZIP root is extracted into the runtime's `core/generated/`:

| Path | Content |
| --- | --- |
| `program.st` | The ST source |
| STruC++ artefacts | `generated.hpp`, `*.cpp` (per POU and `configuration.cpp`), `generated_debug.cpp`, `debug-map.json` |
| `strucpp_runtime/include/*.hpp` | STruC++'s runtime headers, from the same STruC++ version |
| `defines.h` | `#define PROGRAM_MD5 "<md5 of program.st>"` |
| `c_blocks.h` | `// Empty file` when the program has no C/C++ POUs |
| `conf/modbus_master.json` | Modbus master device list (only when the program polls devices) |

- The runtime's `scripts/compile.sh` rejects MatIEC-era files (`Config0.c`, `glueVars.c`). It
  requires `generated.hpp`, at least one `.cpp` and `strucpp_runtime/include/`.
- The runtime's entry shim instantiates `strucpp::Configuration_CONFIG0`, so the program **must**
  declare `CONFIGURATION Config0`.
- ZIP entries must be stored or deflated. Path traversal, compression ratios above 1000:1 and
  executable extensions are refused (`webserver/plcapp_management.py:analyze_zip`).

### 3. The REST API

The API is documented in the runtime's `docs/API.md`. It is no longer "internal to the Editor",
as ADR-0003 feared.

| Step | Call | Observed |
| --- | --- | --- |
| Bootstrap | `POST /api/create-user` (first user needs no token) | `201`; later calls `401`/`409` |
| Login | `POST /api/login` | `200 {"access_token": …}`; token lifetime 15 min, `POST /api/renew` |
| Upload | `POST /api/upload-file` (multipart `file`) | `200 {"CompilationStatus":"COMPILING","UploadFileFail":""}` |
| Build | `GET /api/compilation-status` until `SUCCESS`/`FAILED` | `SUCCESS` after **2.0 s**; `logs` and `exit_code` on failure |
| Start | `GET /api/start-plc` | `{"status":"START:OK"}`; status `STATUS:EMPTY` until started |
| Status | `GET /api/status` | `{"status":"STATUS:RUNNING","switchPosition":"run"}` |
| Stop | `GET /api/stop-plc` | `{"status":"STOP:OK"}` |
| Logs | `GET /api/runtime-logs` | JSON list `{id, level, message, timestamp}` |
| Health | `GET /api/version` (no token) | `{"version":"v4.4.1"}` |

Status strings carry a prefix (`STATUS:RUNNING`, `START:OK`); the adapter strips it.

### 4. Polling an external Modbus slave (ADR-0004)

**Yes.** The runtime's `modbus_master` plugin is enabled by the upload's
`conf/modbus_master.json` and polls any number of TCP or RTU slaves. The spike used our own Modbus
TCP slave (`aiplc_simulator.modbus_slave`), running on the host, with this device:

```json
[{
  "name": "plant", "protocol": "MODBUS",
  "config": {
    "type": "SLAVE", "transport": "tcp", "host": "172.17.0.1", "port": 15020,
    "reconnect": true, "timeout_ms": 1000, "slave_id": 1,
    "io_points": [
      {"fc": 2,  "offset": "0x0000", "iec_location": "%IX0.0", "len": 4, "cycle_time_ms": 50, "error_handling": "set-to-zero"},
      {"fc": 15, "offset": "0x0000", "iec_location": "%QX0.0", "len": 2, "cycle_time_ms": 50, "error_handling": "set-to-zero"}
    ]
  }
}]
```

**Address mapping:** each `io_point` maps `len` consecutive Modbus addresses, starting at
`offset`, onto consecutive IEC locations starting at `iec_location`. With offset 0 and `%IX0.0`,
discrete input `n` is `%IX(n div 8).(n mod 8)`, read with FC 2. Likewise coil `n` is
`%QX(n div 8).(n mod 8)`, written with FC 15. This was tested for inputs 0–3 and coils 0–1. The
program's located variables are therefore the plant's I/O map, unchanged. Registers use FC 4 (input registers → `%IW`) and FC 16 (holding
registers ← `%QW`). These are supported by the plugin but not exercised in this spike.
`error_handling: "set-to-zero"` makes a lost plant read as all-off rather than "last value", which
is the safe behaviour for verification.

### 5. Behaviour observed

Program: a start/stop latch with E-stop and a run-feedback fault timer (`TON`), task interval
20 ms (`packages/plc/tests/fixtures/motor_start_stop.st`).

| Step | Result |
| --- | --- |
| Idle | `MOTOR = FALSE`, `FAULT = FALSE` |
| `START_PB` and `RUN_FB` set on the slave | `MOTOR = TRUE` after **0.06 s** |
| `START_PB` released | `MOTOR` stays `TRUE` (latched) |
| `ESTOP` set | `MOTOR = FALSE` after **0.12 s** |
| Requests served by the slave | 528 in about 13 s, roughly 2 polls per 50 ms cycle |

The integration test `packages/plc/tests/integration/test_runtime_e2e.py` repeats this run
through our own adapters (compiler sandbox, packager, `OpenPlcV4Adapter`, test plant), and adds
the run-feedback fault: a motor that never confirms it runs trips `FAULT` after the 2 s timer.

### 6. Environment notes

- `--cap-add SYS_RESOURCE` (in upstream's `docker run` example) is refused by this host's
  kernel. The runtime runs without it.
- With `SYS_NICE`, `SCHED_FIFO` is still denied under cgroup v1, so scan threads run with default
  scheduling. The runtime logged one scan overrun in 659 scans. Timing in verification must
  therefore be judged in scans and margins, not exact milliseconds. B4 measures it.
- The runtime serves `webserver/certOPENPLC.pem` and `keyOPENPLC.pem` if they exist; otherwise it
  generates a self-signed certificate at start-up. Compose mounts a local certificate
  (`scripts/plc-dev-certs.sh`) so the adapter verifies TLS.
- The first `create-user` call needs no token, so whoever reaches a fresh runtime first becomes
  its admin. The REST port is bound to loopback, and the adapter bootstraps the admin from
  `AIPLC_PLC_RUNTIME_USERNAME` and `AIPLC_PLC_RUNTIME_PASSWORD` before anything else.
- Docker builds behind a TLS-intercepting proxy need its CA. The compiler image accepts one as an
  optional BuildKit secret (`extra_ca`) and keeps verification on.

## Consequences

- ADR-0003 is validated: the v4 path is scripted end to end, so the v3 fallback is not needed.
- ADR-0004 is accepted with the mapping above.
- `packages/plc` reproduces the editor's package layout in `ProgramPackager`. Upstream marks that
  layout as the editor's contract, so a runtime upgrade must re-run the integration suite.
- STruC++ is licensed **GPL-3.0-only** with a runtime-library exception (SPDX headers and
  `package.json`), not "or later" as ADR-0003 says; see `docs/architecture/third-party.md`.
