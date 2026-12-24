"""The commands of the machine at the rig: what they refuse to start without."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from aiplc_core.kernel.config import Settings
from aiplc_worker import __main__, site


def settings(**values: Any) -> Settings:
    return Settings(_env_file=None, **values)  # type: ignore[call-arg]


def no_logging(_level: str, *, json: bool) -> None:
    """Nothing: the real one is global and would keep the captured output."""


def test_every_missing_setting_is_named(tmp_path: Path) -> None:
    missing = site.missing_settings(settings())
    assert [line.split()[0] for line in missing] == [
        "AIPLC_SITE_ID",
        "AIPLC_SITE_RUNTIME_URL",
        "AIPLC_SITE_RUNTIME_PASSWORD",
        "AIPLC_SITE_RUNTIME_CA_FILE",
        "AIPLC_SITE_BOARD_LINK",
    ]
    certificate = tmp_path / "runtime.crt"
    complete = {
        "site_id": "lab-rig",
        "site_runtime_url": "https://localhost:8453",
        "site_runtime_password": "p" * 16,
        "site_runtime_ca_file": certificate,
        "site_board_link": "rtu:/dev/ttyRIG",
    }
    assert "there is no file" in site.missing_settings(settings(**complete))[0]
    certificate.write_text("x")
    assert site.missing_settings(settings(**complete)) == []
    wrong = site.missing_settings(settings(**{**complete, "site_board_link": "/dev/ttyRIG"}))
    assert len(wrong) == 1 and "AIPLC_SITE_BOARD_LINK" in wrong[0]


def test_a_machine_that_is_no_site_starts_no_site_worker(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(site, "get_settings", settings)
    monkeypatch.setattr(site, "configure_logging", no_logging)  # it is global
    assert __main__.main(["site"]) == 2
    assert "AIPLC_SITE_ID is not set." in capsys.readouterr().err
    assert __main__.main(["site-check"]) == 1
    assert "!! AIPLC_SITE_ID is not set." in capsys.readouterr().out
    assert __main__.main(["site", "now"]) == 2
