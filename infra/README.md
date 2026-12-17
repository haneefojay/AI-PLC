# Infrastructure

Container images and deployment configuration.

- Local development services are defined in the root `compose.yaml`: Postgres and Redis by
  default, and OpenPLC Runtime v4 (pinned by digest) under the profile `plc`.
- [`images/strucpp/`](images/strucpp/README.md): the STruC++ compile sandbox image. The API
  starts one locked-down container per compile (`docs/specs/toolchain.md`).
- Planned: the run-sandbox image (B4); hosting configuration for the public beta (B12).
- Licences of everything shipped in these images: `docs/architecture/third-party.md`.
