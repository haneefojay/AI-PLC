# Infrastructure

Container images and deployment configuration.

- Local development services are defined in the root `compose.yaml`: Postgres and Redis by
  default, and OpenPLC Runtime v4 (pinned by digest) under the profile `plc`.
- [`images/strucpp/`](images/strucpp/README.md): the STruC++ compile sandbox image. The API
  starts one locked-down container per compile (`docs/specs/toolchain.md`).
- The run driver is in `images/sandbox`. [Local operations](../docs/guides/operations.md) uses
  `compose.operations.yaml` and `ops/`. Public hosting remains open.
- Licences of everything shipped in these images: `docs/architecture/third-party.md`.
