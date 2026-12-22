# Toolchain contract (`toolchain.v1`)

- **Version:** 1 · **Status:** Accepted (2026-12-17) · **Phase:** B1 · **Consumed by:** F1
- **Source of truth for shapes:** `apps/api/openapi.json` (schemas `CompileRequest`,
  `CompileResult`, `Diagnostic`, `ToolchainInfo`).
- **Conventions:** [`api-conventions.md`](api-conventions.md) (paths, request ids, error envelope).

`toolchain.v1` lets a client compile Structured Text and read back the compiler's diagnostics,
for example to put markers in an editor. It is stateless: nothing is stored, nothing runs. The
compiler is STruC++ ([ADR-0003](../adr/0003-strucpp-and-openplc-runtime.md)), run in a throwaway
sandbox container for every request.

## 1. Endpoints

| Endpoint                     | Purpose                                                           |
| ---------------------------- | ----------------------------------------------------------------- |
| `POST /v1/toolchain/compile` | Compile one ST source and return its diagnostics                  |
| `GET /v1/toolchain/info`     | The pinned compiler and runtime versions                          |

Both need a session ([`auth.v1`](auth.md)) from B3; without one they answer `401 unauthorized`.
`compile` is rate-limited per user (§4).

The temporary development flag `AIPLC_TOOLCHAIN_ALLOW_ANONYMOUS`, which let callers without a
session compile (limited per client IP) until the sign-in screens existed, was removed in F3. The
playground sends the session like every other call.

## 2. `POST /v1/toolchain/compile`

### Request

```json
{ "source": "PROGRAM main\n  VAR a : INT; END_VAR\n  a := a + 1;\nEND_PROGRAM\n" }
```

| Field    | Type   | Rules                                                                     |
| -------- | ------ | ------------------------------------------------------------------------- |
| `source` | string | Required. The whole program as one file. At most 64 KiB once UTF-8 encoded |

The source is compiled as a single file named `program.st`, with the IEC standard function block
and function libraries available (TON, CTU, …). It does not need a `CONFIGURATION`; a program
that will be uploaded to a runtime does (§6).

### Response (200)

A compile that ran returns **200 whether or not the program compiled**. Compile errors are the
result, not an HTTP error.

```json
{
  "ok": false,
  "diagnostics": [
    {
      "line": 6,
      "column": 8,
      "end_line": 6,
      "end_column": 9,
      "severity": "error",
      "code": null,
      "message": "Undeclared variable 'X'"
    }
  ],
  "compiler": { "name": "strucpp", "version": "1.0.0" },
  "duration_ms": 412
}
```

| Field         | Type                 | Meaning                                                              |
| ------------- | -------------------- | -------------------------------------------------------------------- |
| `ok`          | boolean              | `true` when the program compiled (it may still carry warnings)       |
| `diagnostics` | array of `Diagnostic`| Errors first, then warnings, in the compiler's order. Empty when clean |
| `compiler`    | object               | `name` and `version` of the compiler that produced this result       |
| `duration_ms` | integer              | Wall-clock time of the compile, sandbox start included               |

### `Diagnostic`

| Field        | Type                              | Meaning                                                    |
| ------------ | --------------------------------- | ---------------------------------------------------------- |
| `line`       | integer ≥ 1 or null               | 1-based line in `source`; `null` when the compiler gives no location (for example a missing `END_PROGRAM` at end of file) |
| `column`     | integer ≥ 1 or null               | 1-based column; `null` with `line`                          |
| `end_line`   | integer ≥ 1 or null               | End of the span when the compiler reports one              |
| `end_column` | integer ≥ 1 or null               | End column of the span (exclusive), when reported           |
| `severity`   | `"error"` · `"warning"` · `"info"` | As reported by the compiler                                |
| `code`       | string or null                    | The compiler's diagnostic code, when it has one             |
| `message`    | string                            | The compiler's own message, **unchanged**                   |

**Invariants**

- Diagnostics are never invented, merged, reworded or dropped. A client may decide where to show a
  diagnostic without a location (for example at the end of the file), but the API never guesses one.
- `ok` is `false` if and only if at least one diagnostic has severity `error`.
- `compiler.version` names the exact compiler that ran; it is recorded in run provenance from B4.

### Errors

All errors use the canonical envelope.

| HTTP | `code`                | When                                                                     |
| ---- | --------------------- | ------------------------------------------------------------------------ |
| 401  | `unauthorized`        | No live session (and the development flag is not set)                    |
| 413  | `payload_too_large`   | `source` is over 64 KiB, or the body is over the 1 MB API limit           |
| 422  | `validation_error`    | `source` missing or not a string                                         |
| 429  | `rate_limited`        | Too many compiles from this user (§4); `Retry-After` gives the seconds   |
| 503  | `service_unavailable` | The compiler sandbox could not be started (Docker down, image missing)    |
| 504  | `timeout`             | The compile did not finish within 10 seconds and was killed               |

`timeout` is a new code in the [error catalogue](api-conventions.md#codes) (504, retryable).

## 3. `GET /v1/toolchain/info`

```json
{
  "compiler": { "name": "strucpp", "version": "1.0.0", "image": "aiplc/strucpp:1.0.0" },
  "runtime": {
    "name": "openplc-runtime",
    "version": "v4.4.1",
    "image": "ghcr.io/autonomy-logic/openplc-runtime:v4.4.1@sha256:01190a7e…"
  }
}
```

Values come from configuration (the pinned images), so this endpoint works even when Docker is
down. It never returns secrets or hostnames.

## 4. Limits

| Limit                 | Value                         | Setting                         |
| --------------------- | ----------------------------- | ------------------------------- |
| Source size           | 64 KiB (UTF-8 bytes)          | fixed                           |
| Compile wall clock    | 10 s, then the container is killed | `AIPLC_COMPILE_TIMEOUT_SECONDS` |
| Compiles per user (per client IP under the development flag) | 30 per 60 s (sliding window) | `AIPLC_COMPILE_RATE_LIMIT`, `AIPLC_COMPILE_RATE_WINDOW_SECONDS` |

The first compile on a machine is slower, because the image is still on a cold disk. The run worker
compiles a small fixed program at startup, with a 60 s limit of its own, before it takes a run. If
that fails, the worker logs it and starts anyway.

From B3 the limit is kept in Redis, so it holds across API processes (in B1 it was held in the
API process).

## 5. Sandbox

Every compile runs in a new container from the pinned compiler image and is removed afterwards:
no network, read-only root filesystem, a size-limited `tmpfs` scratch directory, one CPU, 256 MB
of memory, a process limit, no capabilities, `no-new-privileges`, and a non-root user. The source
is written to the container's standard input; it is never placed on a command line or in a shell
string.

## 6. Programs for the runtime (internal, not HTTP)

`packages/plc` also compiles programs for upload to OpenPLC Runtime v4 (used from B4). Such a
program must declare `CONFIGURATION Config0`, because the runtime's entry shim loads
`Configuration_CONFIG0`. The upload package layout and the Modbus I/O mapping are recorded in
[`docs/spikes/b1-openplc-v4.md`](../spikes/b1-openplc-v4.md) and
[ADR-0004](../adr/0004-plants-as-modbus-slaves.md).

## 7. Versioning

Adding optional response fields is additive. Changing a field's
meaning, or the 200-on-compile-error rule, needs `toolchain.v2`.
