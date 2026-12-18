# Spike B4: a hardened, network-less sandbox for one verification run

- **Date:** 2026-12-18 · **Phase:** B4 · **Outcome:** feasible with the pinned upstream image, no
  rule relaxed
- **Supports:** [ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md)
- **Environment:** the cloud development container (Docker 29.9.3, cgroup v1, default seccomp
  profile). Laptop figures are measured and recorded in B4's Implementation notes.

## Question

Can the pinned OpenPLC Runtime v4 image
(`ghcr.io/autonomy-logic/openplc-runtime:v4.4.1@sha256:01190a7e…`) run as a non-root user with
a read-only root filesystem, no capabilities and no network interface except loopback, and
still build, start and poll a plant? ADR-0016 requires all of these. If the image cannot do it,
the developer chooses what to do. The rule is not relaxed quietly.

## Findings

### 1. The image assumes root, but only in its start script

`start_openplc.sh` exits unless `EUID` is 0. It then makes sure the plugin virtual environments
exist (they are already in the image) and ends with
`exec venvs/runtime/bin/python3 -m webserver.app`. The sandbox skips the script and runs that
last command itself, as uid 10001.

### 2. What the runtime writes

`docker diff` after a full upload, build and scenario with the stock image:

| Path | Written by |
| --- | --- |
| `/workdir/plugins.conf` | Upload: enables the plugins the package needs |
| `/workdir/core/src/drivers/plugins/python/modbus_master/modbus_master.json` | Upload: the Modbus master device list |
| `/workdir/core/generated/` | Upload: the extracted package |
| `/workdir/build/` | Build: `libplc_*.so` |
| `/workdir/webserver/{cert,key}OPENPLC.pem` | Start-up: a self-signed certificate if none exists |
| `/run/runtime/` (`/var/run` is a link to `/run`) | Sockets, `restapi.db`, watchdog state |
| `$HOME/.cache/ccache` | The C++ compiler cache |
| `__pycache__` folders | Python byte-code |

Every path the runtime uses is relative to its working directory (`plugins.conf` lists
`./core/…` and `./venvs/…`).

### 3. The read-only layout that works

- `--read-only`, `--user 10001:10001`, `--cap-drop ALL`, `--security-opt no-new-privileges`,
  the default seccomp profile, and memory, CPU and PID limits.
- Three tmpfs mounts, all owned by uid 10001 with mode 0700:
  - `/sandbox`: `exec` (the build produces a shared library that the runtime loads), 192 MB.
  - `/run`: 16 MB.
  - `/tmp`: 64 MB, also `HOME`, for ccache.
- `PYTHONDONTWRITEBYTECODE=1`.
- The container's command copies `/workdir` except `venvs/` (about 7 MB of 204 MB) into
  `/sandbox/workdir`. It links `venvs` back to the read-only `/workdir/venvs` and runs
  `webserver.app` from there.

With this layout, two golden scenarios of `motor-start-stop` passed through the existing
`ScenarioRunner` (`normal` and `estop-mid-run`, every assertion and safety rule passed, no late
steps). The runtime used 115 MiB of memory and 17 PIDs.

The expected warnings are the same as in the B1 spike: `SCHED_FIFO` and `mlockall` are refused
without capabilities. The runtime logs "no libplc file" at start-up until the first upload.

### 4. Isolation in a shared network namespace

The plant driver starts with `--network none`. The runtime joins its namespace with
`--network container:<driver>`. Results, probed from inside the runtime container:

| Probe | Result |
| --- | --- |
| Interfaces | `lo` only |
| DNS (`example.com`) | Fails: no resolver reachable |
| Egress (`1.1.1.1:443`) | `Network is unreachable` |
| Host (Docker bridge gateway, the Redis port) | `Network is unreachable` |
| Another container on the default bridge | `Network is unreachable` |
| Docker socket | Not present |
| The driver to the runtime's REST API on `127.0.0.1:8443` | Works |

### 5. Timing (cloud container)

| Step | Time |
| --- | --- |
| Pair start-up until the REST API answers (3 tries) | 2.0–2.4 s |
| Pair teardown (`docker rm -f`) | 0.1 s |
| Upload and build of a small program | 1.6 s |
| One 20 s scenario, upload to trace | 22.6–23.6 s |

## Consequences

- ADR-0016's hardening is met with the upstream image, pinned by digest and unmodified. Only
  the start command and the mounts are ours.
- A runtime upgrade must repeat this probe. The list of write paths is the image's contract with
  the sandbox. The sandbox integration tests fail if a write lands outside the tmpfs mounts,
  because the root filesystem is read-only.
