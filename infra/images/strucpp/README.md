# STruC++ compile sandbox image

Pinned STruC++ compiler used by `packages/plc` (`CompilerService`) and, through it, by
`POST /v1/toolchain/compile` (`docs/specs/toolchain.md`).

| Pin | Value |
| --- | --- |
| STruC++ | `v1.0.0` (release tarball `strucpp-1.0.0.tgz`, SHA-256 `b1bfa85a…6fba`) |
| Base image | `node:22-bookworm-slim@sha256:bb1bfa8e…7070` |
| npm dependencies | `package-lock.json` (integrity hashes) |

```sh
docker build -t aiplc/strucpp:1.0.0 infra/images/strucpp      # or: make compiler-image
echo '{"source": "PROGRAM main VAR a : INT; END_VAR a := a + 1; END_PROGRAM"}' \
  | docker run --rm -i --network none aiplc/strucpp:1.0.0 check
```

`driver.mjs` reads one JSON request on stdin and writes one JSON document on stdout:

| Mode | Input | Output |
| --- | --- | --- |
| `version` | none | `{compiler}` |
| `check` | `{source}` | `{compiler, success, diagnostics, formatted}` |
| `bundle` | `{source}` | as `check`, plus `files`: the C++ sources and runtime headers OpenPLC Runtime v4 builds |
| `test` | `{source, tests}` | `{compiler, success, test: {passed, exit_code, output}}` from STruC++'s ST test runner |

The program never reaches a command line or a shell. `packages/plc` runs the container with no
network, a read-only root filesystem, a tmpfs at `/work`, one CPU, 256 MB of memory, a process
limit, no capabilities and user `10001`.

To move to a new STruC++ release: change `STRUCPP_VERSION` and `STRUCPP_SHA256` in the
`Dockerfile`, the `file:` version in `package.json`, regenerate `package-lock.json` with the new
tarball next to it (`npm install --package-lock-only --ignore-scripts`), update
`AIPLC_COMPILER_IMAGE`, and re-run the integration suite.
