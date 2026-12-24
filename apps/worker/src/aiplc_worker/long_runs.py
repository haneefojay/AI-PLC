"""The broker of the worker for long runs (``python -m aiplc_worker long-runs``)."""

from __future__ import annotations

from aiplc_worker.run_worker import RunWorker

broker = RunWorker("long-runs").queue.broker
