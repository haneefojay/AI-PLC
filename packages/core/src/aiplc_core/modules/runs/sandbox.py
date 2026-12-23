"""The run sandbox (ADR-0016 section 1): a driver and a runtime container per run.

- The **driver** (``aiplc/sandbox``, trusted) has no network at all (``--network none``). The
  worker talks to it over stdin/stdout (docs/specs/sandbox-protocol.md).
- The **runtime** (the pinned upstream OpenPLC image, untrusted) joins the driver's network
  namespace, so the two reach each other on loopback and nothing else.
- Both run non-root with a read-only root filesystem, tmpfs where they write, every
  capability dropped, ``no-new-privileges``, Docker's default seccomp profile and memory, CPU
  and PID limits. The worker enforces the wall-clock limit.
- Each run gets its own runtime password and TLS certificate. Both containers carry the
  ``io.zoralogic.run``, ``io.zoralogic.attempt`` and ``io.zoralogic.worker`` labels, so the
  reaper finds them after a crash. ``io.zoralogic.installation`` keeps it away from the runs of
  another installation on the same machine, such as a test run beside a long run.

Only the run worker has the Docker socket (ADR-0016 section 3).
"""

from __future__ import annotations

import asyncio
import contextlib
import datetime as dt
import hashlib
import ipaddress
import secrets
import uuid
from collections import deque
from dataclasses import dataclass, field

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from sqlalchemy.engine import make_url

from aiplc_core.kernel.logging import get_logger
from aiplc_simulator.driver.protocol import MAX_OUTBOUND_LINE

log = get_logger("aiplc.runs.sandbox")

LABEL_RUN = "io.zoralogic.run"
LABEL_ATTEMPT = "io.zoralogic.attempt"
LABEL_WORKER = "io.zoralogic.worker"
LABEL_INSTALLATION = "io.zoralogic.installation"
RUNTIME_USER = "10001:10001"
RUNTIME_PORT = 8443
RUNTIME_USERNAME = "run-admin"

# The runtime's start script insists on root, so the runtime starts its web server directly.
# It copies the image's working directory (minus its virtualenvs) to a tmpfs, because the root
# filesystem is read-only, writes the run's certificate, and forgets the key's variable.
RUNTIME_ENTRY = r"""set -eu
mkdir -p /sandbox/workdir
cd /workdir
for e in * .installed; do [ "$e" = venvs ] && continue; cp -a "$e" /sandbox/workdir/; done
ln -s /workdir/venvs /sandbox/workdir/venvs
printf '%s' "$AIPLC_TLS_CERT" > /sandbox/workdir/webserver/certOPENPLC.pem
printf '%s' "$AIPLC_TLS_KEY" > /sandbox/workdir/webserver/keyOPENPLC.pem
unset AIPLC_TLS_KEY AIPLC_TLS_CERT
cd /sandbox/workdir
exec /workdir/venvs/runtime/bin/python3 -m webserver.app"""


class SandboxError(Exception):
    """The sandbox could not be created or failed (the run ends ``error``/``sandbox_error``)."""


def installation_id(database_url: str) -> str:
    """Workers that share a database are one installation. The label tells nothing about it."""
    url = make_url(database_url)
    where = f"{url.host}:{url.port}/{url.database}"
    return hashlib.sha256(where.encode()).hexdigest()[:12]


@dataclass(frozen=True)
class SandboxConfig:
    installation: str
    docker_binary: str
    driver_image: str
    runtime_image: str
    driver_memory_mb: int = 256
    runtime_memory_mb: int = 768
    cpus: float = 1.0
    start_timeout_seconds: float = 30.0


@dataclass(frozen=True)
class RunTls:
    cert_pem: str
    key_pem: str


def make_tls() -> RunTls:
    """A one-day self-signed certificate for ``localhost`` and ``127.0.0.1``, made per run."""
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
    now = dt.datetime.now(dt.UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(minutes=5))
        .not_valid_after(now + dt.timedelta(days=1))
        .add_extension(
            x509.SubjectAlternativeName(
                [x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]
            ),
            critical=False,
        )
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    return RunTls(
        cert_pem=cert.public_bytes(serialization.Encoding.PEM).decode("ascii"),
        key_pem=key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        ).decode("ascii"),
    )


def _hardening(labels: dict[str, str]) -> list[str]:
    args = [
        "--user", RUNTIME_USER,
        "--read-only",
        "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges",
    ]  # fmt: skip
    for key, value in labels.items():
        args += ["--label", f"{key}={value}"]
    return args


def _tmpfs(path: str, size_mb: int, *, exec_: bool = False) -> list[str]:
    mode = "exec" if exec_ else "noexec"
    return ["--tmpfs", f"{path}:rw,{mode},nosuid,size={size_mb}m,uid=10001,gid=10001,mode=0700"]


@dataclass
class SandboxPair:
    """A running pair. ``send`` and ``read_line`` speak to the driver."""

    name: str
    driver: asyncio.subprocess.Process
    password: str
    tls: RunTls
    stderr_tail: deque[str] = field(default_factory=lambda: deque[str](maxlen=20))
    _stderr_task: asyncio.Task[None] | None = None

    @property
    def driver_name(self) -> str:
        return f"{self.name}-driver"

    @property
    def runtime_name(self) -> str:
        return f"{self.name}-runtime"

    @property
    def runtime_url(self) -> str:
        return f"https://127.0.0.1:{RUNTIME_PORT}"

    async def send(self, line: bytes) -> None:
        stdin = self.driver.stdin
        if stdin is None or stdin.is_closing():
            raise SandboxError("The sandbox driver is not accepting input.")
        stdin.write(line)
        await stdin.drain()

    async def read_line(self) -> bytes:
        """The next line from the driver (b"" at end of output). Raises on an over-long line."""
        stdout = self.driver.stdout
        if stdout is None:
            return b""
        try:
            return await stdout.readline()
        except (ValueError, asyncio.LimitOverrunError) as exc:
            raise SandboxError("The sandbox driver sent a line that is too long.") from exc


_PS_FORMAT = f'{{{{.ID}}}}\t{{{{.Label "{LABEL_RUN}"}}}}\t{{{{.Label "{LABEL_WORKER}"}}}}'


class SandboxManager:
    def __init__(self, config: SandboxConfig) -> None:
        self._config = config

    @property
    def config(self) -> SandboxConfig:
        return self._config

    async def _docker(self, *args: str, limit_seconds: float = 30.0) -> tuple[int, str, str]:
        process = await asyncio.create_subprocess_exec(
            self._config.docker_binary,
            *args,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            out, err = await asyncio.wait_for(process.communicate(), limit_seconds)
        except TimeoutError:
            with contextlib.suppress(ProcessLookupError):
                process.kill()
            await process.wait()
            raise SandboxError(f"docker {args[0]} did not finish in time") from None
        return process.returncode or 0, out.decode(errors="replace"), err.decode(errors="replace")

    async def start(self, run_id: uuid.UUID, *, attempt: int, worker_id: str) -> SandboxPair:
        """Create the pair and wait until both containers run. Tears down on failure."""
        cfg = self._config
        name = f"zoralogic-run-{run_id.hex[:16]}-{attempt}"
        labels = {
            LABEL_RUN: str(run_id),
            LABEL_ATTEMPT: str(attempt),
            LABEL_WORKER: worker_id,
            LABEL_INSTALLATION: cfg.installation,
        }
        tls = make_tls()
        password = secrets.token_urlsafe(24)
        cpus = f"{cfg.cpus:g}"
        driver = await asyncio.create_subprocess_exec(
            cfg.docker_binary, "run", "-i", "--rm",
            "--name", f"{name}-driver",
            "--network", "none",
            *_hardening(labels),
            *_tmpfs("/tmp", 16),  # noqa: S108 - a tmpfs inside the container
            "--memory", f"{cfg.driver_memory_mb}m", "--memory-swap", f"{cfg.driver_memory_mb}m",
            "--cpus", cpus, "--pids-limit", "64",
            cfg.driver_image,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            limit=MAX_OUTBOUND_LINE + 2,
        )  # fmt: skip
        pair = SandboxPair(name=name, driver=driver, password=password, tls=tls)
        pair._stderr_task = asyncio.create_task(self._drain_stderr(pair, run_id))  # pyright: ignore[reportPrivateUsage]
        try:
            await self._wait_running(pair.driver_name, driver)
            code, _, err = await self._docker(
                "run", "-d", "--rm",
                "--name", pair.runtime_name,
                "--network", f"container:{pair.driver_name}",
                *_hardening(labels),
                *_tmpfs("/sandbox", 192, exec_=True),
                *_tmpfs("/run", 16),
                *_tmpfs("/tmp", 64),  # noqa: S108 - a tmpfs inside the container
                "-e", "HOME=/tmp",
                "-e", "PYTHONDONTWRITEBYTECODE=1",
                "-e", f"AIPLC_TLS_CERT={tls.cert_pem}",
                "-e", f"AIPLC_TLS_KEY={tls.key_pem}",
                "--memory", f"{cfg.runtime_memory_mb}m",
                "--memory-swap", f"{cfg.runtime_memory_mb}m",
                "--cpus", cpus, "--pids-limit", "256",
                "--entrypoint", "sh",
                cfg.runtime_image, "-c", RUNTIME_ENTRY,
                limit_seconds=cfg.start_timeout_seconds,
            )  # fmt: skip
            if code != 0:
                raise SandboxError(f"The runtime container did not start: {err.strip()[:300]}")
        except BaseException:
            await self.teardown(pair)
            raise
        log.info("sandbox.started", run_id=str(run_id), name=name)
        return pair

    async def _wait_running(self, container: str, driver: asyncio.subprocess.Process) -> None:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self._config.start_timeout_seconds
        while loop.time() < deadline:
            if driver.returncode is not None:
                raise SandboxError("The sandbox driver exited while starting.")
            code, out, _ = await self._docker("inspect", "-f", "{{.State.Running}}", container)
            if code == 0 and out.strip() == "true":
                return
            await asyncio.sleep(0.1)
        raise SandboxError("The sandbox driver did not start in time.")

    async def _drain_stderr(self, pair: SandboxPair, run_id: uuid.UUID) -> None:
        stream = pair.driver.stderr
        if stream is None:
            return
        while True:
            try:
                line = await stream.readline()
            except (ValueError, asyncio.LimitOverrunError):
                continue
            if not line:
                return
            text = line.decode(errors="replace").rstrip()[:2000]
            pair.stderr_tail.append(text)
            log.debug("sandbox.driver_log", run_id=str(run_id), line=text)

    async def teardown(self, pair: SandboxPair) -> None:
        """Remove both containers. Safe to call more than once; never raises."""
        try:
            await self._docker("rm", "-f", pair.runtime_name, pair.driver_name, limit_seconds=30)
        except Exception as exc:
            log.error("sandbox.teardown_failed", name=pair.name, error=type(exc).__name__)
        stdin = pair.driver.stdin
        if stdin is not None and not stdin.is_closing():
            stdin.close()
        if pair.driver.returncode is None:
            with contextlib.suppress(ProcessLookupError):
                pair.driver.kill()
        with contextlib.suppress(Exception):
            await asyncio.wait_for(pair.driver.wait(), 10)
        task = pair._stderr_task  # pyright: ignore[reportPrivateUsage]
        if task is not None:
            task.cancel()
            with contextlib.suppress(BaseException):
                await task

    async def labelled(self) -> list[tuple[str, str, str]]:
        """This installation's run containers: (container id, run id, worker id)."""
        code, out, err = await self._docker(
            "ps", "-a",
            "--filter", f"label={LABEL_RUN}",
            "--filter", f"label={LABEL_INSTALLATION}={self._config.installation}",
            "--format", _PS_FORMAT,
        )  # fmt: skip
        if code != 0:
            raise SandboxError(f"docker ps failed: {err.strip()[:300]}")
        found: list[tuple[str, str, str]] = []
        for line in out.splitlines():
            parts = line.split("\t")
            if len(parts) == 3:
                found.append((parts[0], parts[1], parts[2]))
        return found

    async def remove(self, container_ids: list[str]) -> None:
        if container_ids:
            await self._docker("rm", "-f", *container_ids)

    async def image_reference(self, image: str) -> str:
        """``image@<id>`` for provenance (local builds have no registry digest)."""
        code, out, _ = await self._docker("image", "inspect", "-f", "{{.Id}}", image)
        if code != 0 or not out.strip():
            return image
        if "@sha256:" in image:
            return image
        return f"{image}@{out.strip()}"
