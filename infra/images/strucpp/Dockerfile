# STruC++ compile sandbox (ADR-0003, docs/specs/toolchain.md section 5).
#
# One container per compile: packages/plc starts it with no network, a read-only root
# filesystem, a tmpfs scratch directory, CPU, memory and process limits, no capabilities and
# this image's non-root user. The program arrives on stdin as JSON; see driver.mjs.
#
# Build: docker build -t aiplc/strucpp:1.0.0 infra/images/strucpp
#
# Pins: the Node base image by digest, the STruC++ release tarball by version and SHA-256,
# and its npm dependencies by package-lock.json integrity hashes.
#
# Behind a TLS-intercepting proxy, pass its CA bundle as an optional build secret (verification
# stays on): docker build --secret id=extra_ca,src=/path/to/ca.pem ...

ARG NODE_IMAGE=node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070

FROM ${NODE_IMAGE} AS fetch
ARG STRUCPP_VERSION=1.0.0
ARG STRUCPP_SHA256=b1bfa85a534a9c1c4b80dc261997160371cf84b328d82dbd715ab11e7fe66fba
WORKDIR /opt/aiplc-strucpp
ADD --checksum=sha256:${STRUCPP_SHA256} \
    https://github.com/Autonomy-Logic/STruCpp/releases/download/v${STRUCPP_VERSION}/strucpp-${STRUCPP_VERSION}.tgz \
    ./strucpp-${STRUCPP_VERSION}.tgz
COPY --chmod=0644 package.json package-lock.json ./
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi \
    && npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && rm strucpp-${STRUCPP_VERSION}.tgz
COPY --chmod=0644 driver.mjs ./

FROM ${NODE_IMAGE}
ARG STRUCPP_VERSION=1.0.0
# g++ builds the native runner of STruC++'s ST unit tests (driver mode "test").
RUN apt-get update \
    && apt-get install -y --no-install-recommends g++ \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 compiler \
    && useradd --system --uid 10001 --gid compiler --no-create-home --shell /usr/sbin/nologin compiler
# The compiler never installs packages at run time. Drop npm and its bundled tools.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=fetch /opt/aiplc-strucpp /opt/aiplc-strucpp
LABEL org.opencontainers.image.title="aiplc-strucpp" \
      org.opencontainers.image.description="STruC++ compile sandbox for Zoralogic" \
      io.zoralogic.strucpp.version="${STRUCPP_VERSION}"
ENV NODE_ENV=production \
    TMPDIR=/work \
    HOME=/work
USER 10001:10001
WORKDIR /work
ENTRYPOINT ["node", "/opt/aiplc-strucpp/driver.mjs"]
CMD ["version"]
