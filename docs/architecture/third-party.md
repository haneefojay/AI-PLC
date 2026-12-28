# Third-party components and licences

The register of external components that ship with, or run inside, Zoralogic (the PLC toolchain,
from B3 the account, queue and email libraries, and from B4 the run sandbox image):
what each is, the pinned version, its licence and what that licence asks of us. Update it in
the same pull request that adds or upgrades a component. Ordinary library dependencies
(FastAPI, Pydantic, httpx2 and the rest) are permissively licensed and tracked by `uv.lock` and
`pnpm-lock.yaml`. They are listed here only when they run in a special place.

This is an engineering record, not legal advice. The obligations below must be confirmed by a
licence review before the public beta (B12), and before B9 ships anything to a user's hardware.

## Register

| Component | Version (pin) | Licence | Where it runs | Distributed to users? |
| --- | --- | --- | --- | --- |
| Sentry Python SDK | 2.78.0 in `uv.lock` | MIT | Optional API and worker error reporting | No |
| Prometheus Python client | 0.27.0 in `uv.lock` | Apache-2.0 | Aggregate API metrics | No |
| Prometheus and promtool | Digest in `compose.operations.yaml` | Apache-2.0 | Local monitoring and alert tests | No |
| Grafana OSS | Digest in `compose.operations.yaml` | AGPL-3.0-only | Local unmodified dashboard server | No |
| Nginx | Digest in `compose.operations.yaml` | BSD-2-Clause | Local scrape endpoint and edge test | No |
| Trivy | 0.69.3 | Apache-2.0 | Local and CI scans | No |
| Locust | 2.42.6 | MIT | Disposable worker load tests | No |
| STruC++ compiler | 1.0.0, tarball SHA-256 in `infra/images/strucpp/Dockerfile` | GPL-3.0-only (compiler); GPL-3.0-only WITH STruCpp-runtime-exception (runtime headers) | Compile sandbox image `aiplc/strucpp`, on our servers | No (hosted) |
| OpenPLC Runtime v4 | v4.4.1, digest in `compose.yaml` and `aiplc_plc.pins` | GPLv3, or a commercial licence from Autonomy Logic | Runtime container, on our servers (from B4 one per run, unmodified, inside the sandbox pair); from B9 also on the user's target | Not yet; yes from B9 |
| Run sandbox driver image | `aiplc/sandbox:0.8.0`, built from `infra/images/sandbox` on `python:3.13-slim-bookworm` pinned by digest; Python dependencies pinned by version and hash in `requirements.txt` (exported from `uv.lock`: Pydantic, PyYAML, jsonschema, httpx2, structlog and their dependencies, all MIT, BSD or Apache-2.0) | Python: PSF-2.0; Debian packages under their own licences; the simulator and adapter inside are our own code | Run sandbox pair, on our servers ([ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md)) | No (hosted) |
| Node.js base image | `node:22-bookworm-slim`, digest in the Dockerfile | MIT (Node.js); Debian packages under their own licences | Compile sandbox image | No |
| GCC (`g++`) | Debian bookworm package | GPL-3.0-or-later with the GCC Runtime Library Exception | Compile sandbox image (ST unit tests) | No |
| Winloop | `==0.8.4` (Windows development only) | MIT / Apache-2.0 | Async database and Docker subprocess support | No |
| pymodbus | `>=3.16,<4` (dev dependency only) | BSD-3-Clause | Test suite: conformance client for our Modbus slave | No |
| Taskiq | `==0.13.0` (exact; pre-1.0) | MIT | API and worker: job queue ([ADR-0015](../adr/0015-taskiq-redis-streams-queue.md)) | No |
| taskiq-redis | `==1.2.4` (exact) | MIT | API and worker: Redis Streams broker | No |
| fastapi-mail | `==1.6.9` (released 17 Dec 2026; maintained) | MIT | Worker: SMTP sending of account email | No |
| pwdlib (Argon2 via argon2-cffi) | `==0.4.2` | MIT (argon2-cffi: MIT) | API: password hashing | No |
| pyotp | `>=2.12.5,<3` | MIT | API: TOTP | No |
| cryptography | `>=50,<52` | Apache-2.0 or BSD-3-Clause | API and worker: AES-GCM for TOTP secrets and queued email payloads | No |
| psycopg 3 | `>=3.3.10,<4` | LGPL-3.0-only | API and worker: Postgres driver, used unmodified as a library | No |
| SQLAlchemy, Alembic | `>=2.1.10,<2.2`, `>=1.20.1,<2` | MIT | API and worker: database access and migrations ([ADR-0014](../adr/0014-sqlalchemy-and-alembic.md)) | No |
| Common-password list | NCSC "100k most used passwords" via SecLists (`Passwords/Common-Credentials/100k-most-used-passwords-NCSC.txt`, SHA-256 `c2e56968…c576e0`), NFKC-normalised, case-folded, 8+ characters kept | MIT (SecLists) | API: password blocklist, `aiplc_core/modules/identity/data/common-passwords.txt.gz` | Yes, inside our package (attribution kept here) |
| Mailpit | Docker image pinned in `compose.yaml` | MIT | Local development only: SMTP catcher | No |
| import-linter | `==2.18` (dev dependency only) | BSD-2-Clause | Development and CI: enforces the backend module boundaries ([ADR-0017](../adr/0017-modular-monolith-backend.md)) | No |
| pyserial | `>=3.5,<4` (dev dependency only) | BSD-3-Clause | Tests, and the serial gateway for Windows (`firmware/mega-io/tools/`), whose user installs it | No |
| Arduino core for AVR, avr-gcc, avr-libc | Ubuntu packages in CI; the Arduino IDE's own when a person loads the board | LGPL-2.1, GPL-3.0 with the runtime exception, BSD | Compile the I/O board's firmware. Our sketch is linked with the core on our own Mega | No |
| xmlschema (with elementpath) | `>=4.1` (dev dependency only) | MIT | Tests: validates PLCopen XML exports | No |
| PLCopen TC6 XML schema | 2.01, SHA-256 in `scripts/fetch-tc6-schema.sh` | None stated ("All rights reserved" in its document) | Tests only: downloaded from plcopen.org by `make tc6-schema`, **never committed** | No |

STruC++'s licence is **GPL-3.0-only**, as its `package.json` and SPDX headers state. ADR-0003
says "or later"; the B1 spike corrected it (`docs/spikes/b1-openplc-v4.md`).

## What the licences ask of us

**Hosting is not distribution.** GPLv3 has no network-use clause (unlike the AGPL), so
running STruC++ and the runtime on our servers, and showing users the results, does not oblige
us to publish our own source. We use both unmodified, as pinned upstream releases.

**Programs compiled by STruC++ are not GPL-bound.** The runtime-library exception lets code
generated by STruC++, combined with its runtime headers, be conveyed under any terms. A user's
PLC program stays the user's.

**Deploying to a user's controller (B9) is distribution.** When we send the OpenPLC Runtime
to hardware a user owns, the GPLv3 applies to that copy. The runtime's `LICENSING.md` says the
recipient must be able to get the complete corresponding source, "including the PLC programs and
drivers that run combined with it". For B9 that means one of:

1. Offer the runtime's source (the pinned upstream tag) and the deployed program's source to the
   user, who already owns the program. This is the default for the reference rig.
2. Buy a commercial runtime licence per target from Autonomy Logic, which removes the GPLv3
   obligations for that device.

[ADR-0021](../adr/0021-deploy-on-site-with-a-fail-safe-board.md) chose option 1 for our own rig. Deploying to hardware of
other people needs this decision again, before it is offered.

**Our own modifications.** We do not patch STruC++ or the runtime. If we ever do, the patch is
published with the image that contains it, and this register says so.

**psycopg 3 (LGPL-3.0).** We use it unmodified as a dynamically imported library. The LGPL asks
that users of a distributed product can replace the library; that matters only if we ever ship
the API to users (an on-premises edition), and installing from `uv.lock` keeps it replaceable.
