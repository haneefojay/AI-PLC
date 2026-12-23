# `export.v1`: taking a program out of the product

- **Version:** 1 · **Status:** Accepted (2026-12-23) · **Phase:** B8 · **Consumed by:** web (F8)
- **Related:** [`runs.v1`](runs.md) · [`ladder.v1`](ladder-model.md) · [`plants.v1`](plants.md) ·
  [ADR-0004](../adr/0004-plants-as-modbus-slaves.md) · [ADR-0005](../adr/0005-ladder-model-as-generation-target.md) ·
  [API conventions](api-conventions.md)
- **Source of truth for shapes:** `apps/api/openapi.json` (tag `exports`)

A saved program version can be downloaded in two formats. Both hold **Structured Text**: the ladder of a
ladder program is not exported (§7).

| Format | File | For |
| --- | --- | --- |
| `st` | The exact verified text under a header | Keeping, reading, OpenPLC |
| `plcopen-xml` | A PLCopen TC6 project with one or more Structured Text POUs and **no I/O addresses** | Importing into CODESYS and other IEC 61131-3 tools |

Both say what was verified, and both carry "Draft — requires engineer review". A program that was not
verified, or that failed, can be exported; the file says so first.

## 1. Endpoints

Every endpoint needs a session and works in the active organisation: another organisation's program is
`404 not_found`. Every member can export. Both share a limit of 60 requests a minute per user.

| Method and path | Success | Errors |
| --- | --- | --- |
| `GET /v1/programs/{program_id}/exports` | `200 ProgramExports` | 401, 404, 429 |
| `GET /v1/programs/{program_id}/export?format=st\|plcopen-xml` | `200`, the file as an attachment | 401, 404, `409 conflict` (this program has no such export; `details` has the reasons), 422 (unknown format), 429 |

`ProgramExports` lets a client show the status **before** a download and offer only what will work. It is
built by the same code as the files, so the two cannot disagree.

| Field | Meaning |
| --- | --- |
| `program_id`, `version` | The program version |
| `written_as` | `st` or `ladder`. A ladder program is still exported as Structured Text |
| `scripted` | Whether the scripted model wrote the program ([runs.v1 §10b](runs.md)); null means not recorded |
| `draft_label` | "Draft — requires engineer review" |
| `verification` | §2 |
| `formats[]` | For each format: `format`, `filename`, `available`, and `reasons[]` (`code`, `message`, `line` or null; the first 20) when it is not available |

Files are UTF-8: `text/plain; charset=utf-8` for `st`, `application/xml` for `plcopen-xml`. The name is the
project's name in lowercase ASCII letters, digits and `-` (at most 60 characters, or `program` when nothing is
left), then `-v<version>`, then `.st` or `.plcopen.xml`.

**The same program and the same result give the same bytes.** The only dates in a file are when the version was
saved and when its run finished.

## 2. What the file says about verification

One rule, used for the endpoint and both files:

1. The **newest finished run of this version that reached a verdict** decides: `passed` or `failed`. Runs that ended
   `cancelled`, `timed_out` or `error` conclude nothing and are skipped.
2. If there is none, and the version is an agent round that its run did not keep, that round's own result decides, and
   it can only be `failed`.
3. Otherwise it is `not_verified`.

`verification` has `status` (`passed`, `failed`, `not_verified`), `summary` (one sentence), and, when a run decided:
`run_id`, `verification_level`, `plant_name`, `scenarios_passed`, `scenarios_total`, `assertions_failed`, `finished_at`.
The header adds the plant version, compiler, runtime, seed and worker version of the run's provenance.

- When the scripted model wrote the program, the header says so; an unknown value reads "Model not recorded"
  ([runs.v1 §10b](runs.md)).
- A requirement that no scenario exercised is named beside a pass, as in the report.
- Nothing in a file says "proven" or "safe".

## 3. The `.st` file

A header comment, one empty line, then the stored source **byte for byte**. The header gives the source's SHA-256, which is
the hash the report shows, so anyone can check the text below it.

The addresses are the verified ones. The header warns that they are for the OpenPLC runtime, that in CODESYS
`%QW0` and `%QX0.0` (and `%IW0` and `%IX0.0`) are the same memory, and that they must be changed before use there.

## 4. The PLCopen XML file

- **Namespace** `http://www.plcopen.org/xml/tc6_0200` (TC6 2.0), which CODESYS and TwinCAT write themselves. The
  published schema is 2.01 (`tc6_0201`); CI validates every reference export against it with only the namespace changed.
- **POUs.** Each `PROGRAM`, `FUNCTION_BLOCK` and `FUNCTION`, in source order, with its declarations as an interface and
  its body as one ST body. The body is the source text, comments included. For a ladder program that keeps each
  rung's id and comment above its statements.
- **No I/O addresses.** Every variable that had one is a plain variable. Its comment holds the direction, the verified
  address, the meaning, the contact type and the scaling, as far as they are known.
- **No configuration.** The task is left out; the header names the verified interval.
- **Header.** At the top of the first `PROGRAM` body: the provenance, the two differences above, an I/O table, "Link every point
  before use", and what an unlinked input does. An unlinked input reads FALSE. For an E-stop that is TRUE while pressed, that
  means "not pressed", so the header names each such tag.
- **Integer arithmetic.** Both formats warn when a program adds, subtracts or multiplies integers of 16 bits or fewer: STruC++ keeps
  intermediate results in 32 bits, other controllers use their own native size, so a 16-bit one can overflow where this
  one did not. (Found in B6.)
- Declared names that are IEC keywords (for example `step`) are listed, because other tools may refuse them.

**Where meanings come from:** the plant the deciding run used, when that exact version is still available; otherwise the
program's own descriptions and comments.

### The check on every export

Nothing leaves without this check. The finished XML is read back, turned into a program again and compared with the stored source token
by token. Apart from comments, white space and the grouping of declarations, only the removed addresses and the removed `CONFIGURATION` may
differ. Any other difference is a defect of ours: the request ends `500` and no file is sent.

This shows that the exported logic is the verified logic. It does not show that another tool runs it the same way: the header says
that the result was obtained on the OpenPLC runtime.

## 5. When there is no XML

The `.st` export always works. The XML is refused, with every reason, when the program could change its meaning or cannot be
written:

| Code | Reason |
| --- | --- |
| `direct_address` | The logic uses an address (`%IX0.0`) instead of a variable |
| `shared_address` | Two variables, two instances of a program or the instances of a function block use the same address. Without addresses they would no longer be one value |
| `memory_address` | A variable is at an address that is not a plain input or output (`%M…`, `%I*`) |
| `global_variables` | `VAR_GLOBAL`, `VAR_EXTERNAL`, `VAR_ACCESS` or `VAR_CONFIG` |
| `unsupported_declaration` | A user type, class, interface, method, action, or a qualifier or type this version does not write |
| `unsupported_initial_value` | An initial value for an array, a structure or a block |
| `nested_comment` | A comment inside a comment. Some tools end it at another place, which would hide or reveal code |
| `unsupported_comment` | `/* … */`, which CODESYS does not know |
| `pragma` | `{…}`, which can switch code on or off in other tools |
| `characters` | A character that XML cannot hold, or an unusual line break that some tools read as the end of a `//` comment and others do not |
| `unreadable` | The text is not a complete program, so it cannot be split into declarations and logic |

## 6. Security

- Names, labels, descriptions and comments are user text. In a file they are always inside a comment that they cannot end
  (the escaping of [`ladder.v1` §4](ladder-model.md)) or in an XML text or attribute written by an XML library.
- File names hold only `a-z`, `0-9`, `-` and `.`.
- Exports read; they store nothing and start no container.

## 7. Decisions

- **No addresses in the XML** (developer, 23 Dec 2026). The verified addresses are positions in OpenPLC's I/O image, where BOOL and
  INT points are separate. In CODESYS they share memory: the tank program's `HMI_LEVEL` (`%QW0`) would overwrite `INLET` and
  `DRAIN` (`%QX0.0`, `%QX0.1`). An address could also match real equipment in the engineer's project by accident, so linking must be a
  deliberate step.
- **Structured Text only** (developer, 23 Dec 2026). ST is what was verified; a ladder (LD) body is a second translation. It starts only after
  the ST import has passed in CODESYS, needs its own check that it behaves exactly like the verified ST, and carries no
  verified label until that check passes. Until then nothing in the API or the product says that a ladder is exported.

## 8. Not in version 1

LD bodies, choosing which run an export cites, an audit event per export, imports, and tests in TIA Portal or Studio 5000.
CODESYS imports are logged in [`docs/evaluation/`](../evaluation/README.md).
