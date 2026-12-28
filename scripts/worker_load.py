# ruff: noqa: S101 - executable load test
"""Locust drives a disposable API. Session credentials stay in the subprocess environment."""

import json
import os
import time
from urllib.parse import urlparse

import gevent
import psutil
from locust import HttpUser, task


class PoolLoad(HttpUser):
    @task
    def burst(self) -> None:
        if urlparse(self.host).hostname != "127.0.0.1":
            raise ValueError("Loopback only")
        member = {"Cookie": os.environ["B12_MEMBER"], "Origin": "http://localhost:3000"}
        staff = {"Cookie": os.environ["B12_STAFF"]}
        body = {"program_id": os.environ["B12_PROGRAM"], "plant_id": "motor-start-stop"}
        pool = psutil.Process(int(os.environ["B12_WORKER"]))
        count = int(os.environ["B12_COUNT"])
        started = time.monotonic()
        try:
            pending = set()
            for _ in range(count):
                response = self.client.post(
                    "/v1/runs", headers=member, allow_redirects=False, json=body
                )
                assert response.status_code == 202, response.status_code
                pending.add(response.json()["id"])
            peak = 0
            cpu = 0.0
            samples = []
            while pending:
                assert time.monotonic() - started < 840
                assert (
                    self.client.get(
                        "/v1/admin/overview", headers=staff, allow_redirects=False
                    ).status_code
                    == 200
                )
                for rid in list(pending):
                    result = self.client.get(
                        "/v1/runs/" + rid,
                        headers=member,
                        allow_redirects=False,
                        name="/v1/runs/{id}",
                    ).json()
                    assert result["status"] not in {"error", "failed", "cancelled", "timed_out"}, (
                        result["status"]
                    )
                    if result["status"] == "passed":
                        pending.remove(rid)
                processes = [pool, *pool.children(recursive=True)]
                try:
                    samples.append(sum(p.memory_info().rss for p in processes))
                    peak = max(peak, samples[-1])
                    cpu = max(cpu, sum(sum(p.cpu_times()[:2]) for p in processes))
                except psutil.NoSuchProcess:
                    pass
                gevent.sleep(2)
            print(
                json.dumps(
                    {
                        "runs_per_minute": 60 * count / (time.monotonic() - started),
                        "peak_pool_rss_mb": peak / 2**20,
                        "end_pool_rss_mb": samples[-1] / 2**20,
                        "sampled_pool_cpu_seconds": cpu,
                        "p95_ms": self.environment.stats.total.get_response_time_percentile(0.95),
                    }
                )
            )
        except Exception:
            self.environment.process_exit_code = 1
            raise
        finally:
            self.environment.runner.quit()
