# Run sandbox driver (ADR-0016, docs/specs/sandbox-protocol.md).
#
# The trusted half of a sandbox pair: it runs the plant engine, the Modbus slave the PLC polls
# and the runtime adapter, with no network interface but loopback (--network none). The
# untrusted OpenPLC runtime container joins its network namespace. The worker starts it with a
# read-only root filesystem, no capabilities, no-new-privileges, this image's non-root user and
# memory, CPU and PID limits, and talks to it over stdin and stdout.
#
# Build from the repository root (the context is limited by Dockerfile.dockerignore):
#   docker build -f infra/images/sandbox/Dockerfile -t aiplc/sandbox:0.4.0 .
# or `make sandbox-image`.
#
# Pins: the Python base image by digest and every dependency by version and hash
# (requirements.txt, exported from uv.lock by `make sandbox-requirements`).
#
# Behind a TLS-intercepting proxy, pass its CA bundle as an optional build secret (verification
# stays on): docker build --secret id=extra_ca,src=/path/to/ca.pem ...

ARG PYTHON_IMAGE=python:3.13-slim-bookworm@sha256:f0fa218d5b06f9b9235024fa061cde2cb141f726de52134471053d2d9b5324a3

FROM ${PYTHON_IMAGE}
ARG SANDBOX_VERSION=0.4.0
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
COPY infra/images/sandbox/requirements.txt /tmp/requirements.txt
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export PIP_CERT=/run/secrets/extra_ca; fi \
    && pip install --require-hashes --no-deps -r /tmp/requirements.txt \
    && rm /tmp/requirements.txt \
    && groupadd --system --gid 10001 sandbox \
    && useradd --system --uid 10001 --gid sandbox --no-create-home --shell /usr/sbin/nologin sandbox
# The engines run from source; the loader finds the plant schema at <root>/schemas.
COPY --chown=10001:10001 packages/plc/src /opt/aiplc/packages/plc/src
COPY --chown=10001:10001 packages/simulator/src /opt/aiplc/packages/simulator/src
COPY --chown=10001:10001 schemas/plant.schema.json /opt/aiplc/schemas/plant.schema.json
ENV PYTHONPATH=/opt/aiplc/packages/plc/src:/opt/aiplc/packages/simulator/src
LABEL org.opencontainers.image.title="aiplc-sandbox" \
      org.opencontainers.image.description="Run sandbox driver for Zoralogic" \
      io.zoralogic.sandbox.version="${SANDBOX_VERSION}"
USER 10001:10001
RUN test -r /opt/aiplc/schemas/plant.schema.json
WORKDIR /tmp
ENTRYPOINT ["python", "-m", "aiplc_simulator.driver"]
