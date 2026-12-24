"""The broker of the run worker (``python -m aiplc_worker runs``)."""

from __future__ import annotations

from aiplc_worker.run_worker import RunWorker

broker = RunWorker("runs").queue.broker
