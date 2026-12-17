# ADR-0003: Compile with STruC++ and execute on OpenPLC Runtime v4, behind adapters

- **Status:** Accepted; validated in B1 on 2026-12-17 ([spike](../spikes/b1-openplc-v4.md), which also
  corrects the STruC++ licence to GPL-3.0-only; see [third-party.md](../architecture/third-party.md))
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

Verification is only credible if generated code is compiled and executed the way a real
controller would run it, not by a home-made interpreter. OpenPLC is an open-source
IEC 61131-3 toolchain. Its current generation (v4) consists of the STruC++ compiler
(Structured Text to C++) and a runtime that executes compiled programs with a real scan
cycle and speaks Modbus.

Known facts (from upstream documentation, December 2026):

- Runtime v4 does not accept raw Structured Text. It accepts a ZIP of C++ sources produced by
  STruC++, uploaded over an HTTPS REST API that is documented as internal to the OpenPLC
  Editor, with JWT authentication.
- The runtime's build pipeline accepts STruC++ output only; MatIEC output is rejected.
- STruC++ is a standalone compiler with a built-in ST unit-test runner. It is licensed
  GPL-3.0-or-later with a runtime-library exception; the runtime is dual-licensed.

Unverified until the spike: that our backend can produce an accepted program ZIP without the
Editor, that the upload API is stable enough to script, and the exact licence obligations for
a hosted product.

## Options considered

1. **OpenPLC v4 (STruC++ + Runtime v4).** Current, maintained, Edition 3 ST, readable C++.
   Upload path is internal and may change.
2. **OpenPLC v3 (MatIEC + Runtime v3).** Mature and widely documented, accepts `.st` uploads,
   supports Modbus slave devices such as an Arduino Mega. Older compiler, legacy stack.
3. **Own ST interpreter.** Full control, but verification would test our interpreter, not a
   real PLC runtime.
4. **CODESYS runtime.** Industry standard, but licensing and automation are unsuitable for a
   hosted product.

## Decision

Use STruC++ for compilation (also as the fast first check in the agent loop) and OpenPLC
Runtime v4 for execution. Both sit behind adapters in `packages/plc` with pinned versions, so
the rest of the system never depends on their APIs directly. If the B1 spike shows the v4
upload path cannot be automated reliably, switch the execution adapter to OpenPLC v3 and
record a superseding ADR.

## Consequences

- The agent gets fast compile feedback from STruC++ without starting a runtime.
- Upstream API changes are contained in one adapter; image versions are pinned.
- Licence obligations for the hosted product must be reviewed before the public beta (B12).
