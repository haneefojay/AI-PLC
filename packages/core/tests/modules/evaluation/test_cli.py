"""The ``aiplc-benchmark`` command: arguments, exit codes and files."""

from __future__ import annotations

import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

import pytest

from aiplc_core.modules.evaluation import cli
from aiplc_core.modules.evaluation.service import BenchmarkRefusedError, BenchmarkStoppedError
from aiplc_core.modules.evaluation.tasks import TaskSet


class _Service:
    """Records the calls; ``run`` raises what it is told to."""

    def __init__(self, error: Exception | None = None) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.error = error

    async def start(self, **given: Any) -> uuid.UUID:
        self.calls.append(("start", given))
        if self.error:
            raise self.error
        return uuid.UUID(int=1)


@pytest.fixture
def use(monkeypatch: pytest.MonkeyPatch) -> Callable[[_Service], None]:
    def _use(service: _Service) -> None:
        async def with_service(work: Callable[[Any], Awaitable[None]]) -> None:
            await work(service)

        async def execute(_: Any, found: uuid.UUID, max_usd: float | None) -> None:
            service.calls.append(("run", {"id": found, "max_usd": max_usd}))

        monkeypatch.setattr(cli, "_with_service", with_service)
        monkeypatch.setattr(cli, "_execute", execute)

    return _use


def test_the_limit_reaches_the_service(use: Callable[[_Service], None]) -> None:
    service = _Service()
    use(service)
    assert cli.main(["run", "--repeats", "2", "--max-usd", "12.5"]) == 0
    assert service.calls[0] == ("start", {"repeats": 2, "max_usd": 12.5, "seed": 1})
    assert cli.main(["resume", str(uuid.UUID(int=1)), "--max-usd", "20"]) == 0
    assert service.calls[-1] == ("run", {"id": uuid.UUID(int=1), "max_usd": 20.0})


@pytest.mark.parametrize(
    ("error", "code", "words"),
    [
        (BenchmarkRefusedError("no prices"), 2, "refused: no prices"),
        (BenchmarkStoppedError("the limit is reached"), 3, "stopped: the limit is reached"),
    ],
)
def test_a_refusal_and_a_stop_have_their_own_exit_code(
    use: Callable[[_Service], None],
    capsys: pytest.CaptureFixture[str],
    error: Exception,
    code: int,
    words: str,
) -> None:
    use(_Service(error))
    assert cli.main(["run"]) == code
    assert words in capsys.readouterr().err


def test_tasks_lists_the_set_and_its_state(capsys: pytest.CaptureFixture[str]) -> None:
    changed = bool(TaskSet().changes())
    assert cli.main(["tasks"]) == int(changed)
    lines = capsys.readouterr().out.splitlines()
    assert len(lines) == len(TaskSet().tasks) + 1
    assert f"{len(TaskSet().tasks)} tasks" in lines[-1]


def test_sweep_requires_explicit_limits_and_never_echoes_config(
    use: Callable[[_Service], None], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    use(_Service())
    path = tmp_path / "config.json"
    path.write_text('{"key":"private value"}', encoding="utf-8")
    with pytest.raises(SystemExit):
        cli.main(["sweep", str(path)])
    assert cli.main(["sweep", str(path), "--max-usd", "1"]) == 2
    assert "private value" not in capsys.readouterr().err
    assert cli.main(["--task-set", "v1", "tasks"]) == 0
    assert "10 tasks" in capsys.readouterr().out
