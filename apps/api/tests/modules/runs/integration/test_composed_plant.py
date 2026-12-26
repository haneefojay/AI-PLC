"""The scripted model's conveyor on the real runtime and sandbox."""

import pytest

from ..test_composed import sorting_run
from .conftest import RealRuns


@pytest.mark.integration
def test_conveyor_sorting(real_runs: RealRuns) -> None:
    c = real_runs.harness.user("sorting@example.com")
    run_id = sorting_run(real_runs, c)
    real_runs.execute(run_id)
    report = c.get(f"/v1/runs/{run_id}/report").json()
    assert report["verification_level"] == "composed_plant"
    assert report["verification_limit"]
    assert report["status"] == "passed", report
