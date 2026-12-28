"""Opt-in single-process local API metrics. Never expose customer labels."""

import asyncio
from pathlib import Path
from time import monotonic, time

from prometheus_client import CollectorRegistry, Counter, Gauge, Histogram, write_to_textfile
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from aiplc_core.kernel.app import Kernel
from aiplc_core.kernel.logging import get_logger
from aiplc_core.modules import runs, usage


class LocalMetrics:
    def __init__(self) -> None:
        self.registry = CollectorRegistry()
        self.requests = Counter("zl_requests", "HTTP responses", registry=self.registry)
        self.errors = Counter("zl_errors", "Server errors", registry=self.registry)
        self.duration = Histogram("zl_request_seconds", "HTTP duration", registry=self.registry)
        self.gauges: dict[str, Gauge] = {}

    async def collect(self, kernel: Kernel, directory: Path) -> None:
        async with kernel.session_factory() as db:
            values = await runs.metrics(db)
            values.update(await usage.metrics(db, kernel.settings.ai_global_monthly_budget_usd))
        for name, key in (("worker", "sweep"), ("sandbox", "reap")):
            values[name + "_available"] = float(
                bool(await kernel.redis.exists("health:runs:" + key))
            )
        await asyncio.to_thread(self._publish, values, directory)

    def _publish(self, values: dict[str, float], directory: Path) -> None:
        values["sample_timestamp"] = time()
        backups = directory.parent / "backups" / "aiplc"
        values["backup_failed"] = float((backups / "failed").exists())
        values["backup_timestamp"] = max(
            (int(p.read_text()) for p in backups.glob("*/verified")), default=0
        )
        for name, value in values.items():
            if name not in self.gauges:
                self.gauges[name] = Gauge(
                    "zl_" + name, name.replace("_", " "), registry=self.registry
                )
            self.gauges[name].set(value)
        directory.mkdir(parents=True, exist_ok=True)
        write_to_textfile(str(directory / "api.prom"), self.registry)
        (directory / "api.prom").chmod(0o644)

    async def monitor(self, kernel: Kernel, directory: Path) -> None:
        while True:
            try:
                await self.collect(kernel, directory)
            except Exception as exc:
                get_logger("metrics").warning("metrics.failed", error=type(exc).__name__)
            await asyncio.sleep(15)


class MeasureHTTP:
    def __init__(self, app: ASGIApp, metrics: LocalMetrics) -> None:
        self.app = app
        self.metrics = metrics

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        start = monotonic()
        status = 500

        async def respond(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            await self.app(scope, receive, respond)
        finally:
            self.metrics.requests.inc()
            self.metrics.duration.observe(monotonic() - start)
            if status >= 500:
                self.metrics.errors.inc()
