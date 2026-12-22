"""Paid check of real generation: motor, tank and a four-step sequence. Never runs in CI.

It is skipped unless ``AIPLC_LIVE_AGENT_SMOKE=1`` and refuses to start without a spending limit
(``AIPLC_LIVE_AGENT_MAX_USD``). See packages/agent/README.md for the command.
"""

from __future__ import annotations

import json
import os
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

import pytest

from aiplc_agent.engine import PROMPT_VERSION, ROOT
from aiplc_core.kernel.config import AIProvider, Settings

from .conftest import RealRuns, confirm_and_start

pytestmark = pytest.mark.integration

OPTED_IN = os.getenv("AIPLC_LIVE_AGENT_SMOKE") == "1" and not os.getenv("CI")
AI_SETTINGS = (
    "ai_provider",
    "ai_model",
    "ai_input_usd_per_million",
    "ai_output_usd_per_million",
    "ai_max_output_tokens",
    "ai_timeout_seconds",
    "ai_round_cap",
    "anthropic_api_key",
    "openai_api_key",
)
CASES = {
    "motor": ("Start a motor", "motor-start-stop"),
    "tank": ("Start a tank cycle", "tank-fill-drain"),
    "batch-mixer": ("A batch mixer: fill, heat, mix and drain", None),
}


def refusal(settings: Settings, limit: str | None) -> str | None:
    """Why the paid check may not start, or None."""
    try:
        usd = Decimal(limit or "")
    except InvalidOperation:
        usd = Decimal(0)
    if not usd.is_finite() or usd <= 0:
        return "Set AIPLC_LIVE_AGENT_MAX_USD to the approved spending limit in US dollars."
    # Without prices every call would count as free and the limit would stop nothing.
    if not (settings.ai_input_usd_per_million and settings.ai_output_usd_per_million):
        return "Set the model's input and output prices."
    openai = settings.ai_provider == AIProvider.OPENAI
    key = settings.openai_api_key if openai else settings.anthropic_api_key
    if not settings.ai_model or key is None:
        return "Set the model and its provider key."
    return None


def test_it_refuses_to_spend_without_a_limit_and_prices() -> None:
    ready = Settings(_env_file=None).model_copy(  # type: ignore[call-arg]
        update={
            "ai_model": "model",
            "anthropic_api_key": "key",
            "ai_input_usd_per_million": Decimal(1),
            "ai_output_usd_per_million": Decimal(1),
        }
    )
    assert refusal(ready, "5") is None
    for limit in (None, "", "0", "-1", "nan", "inf", "five"):
        assert "MAX_USD" in (refusal(ready, limit) or "")
    unpriced = ready.model_copy(update={"ai_output_usd_per_million": Decimal(0)})
    assert "prices" in (refusal(unpriced, "5") or "")
    assert "key" in (refusal(ready.model_copy(update={"anthropic_api_key": None}), "5") or "")


@pytest.mark.skipif(not OPTED_IN, reason="Paid check: needs explicit opt-in and a spending limit")
def test_live_generation(real_runs: RealRuns) -> None:
    """One test, so that one budget covers all the plants."""
    h = real_runs.harness
    limit = os.getenv("AIPLC_LIVE_AGENT_MAX_USD")
    configured = Settings()
    problem = refusal(configured, limit)
    if problem:
        pytest.fail(problem, pytrace=False)
    for name in AI_SETTINGS:
        setattr(h.settings, name, getattr(configured, name))
    # The budget guard reserves the most a call can cost before it is made.
    h.settings.ai_monthly_budget_usd = h.settings.ai_global_monthly_budget_usd = float(limit or 0)
    h.settings.ai_fake = False
    client = h.user("smoke@example.com")
    results: list[dict[str, Any]] = []
    for case, (message, plant) in CASES.items():
        run = confirm_and_start(real_runs, client, message, plant)
        assert not h.settings.ai_fake
        real_runs.execute(run)
        report = client.get(f"/v1/runs/{run}/report").json()
        log = client.get(f"/v1/runs/{run}/agent-log").json()
        results.append(
            {
                "case": case,
                "status": report["status"],
                "failure_category": report["failure_category"],
                "rounds": len(client.get(f"/v1/runs/{run}/rounds").json()),
                "calls": len(log["usage"]),
                "extra_ladder_calls": sum("ladder_problems" in e for e in log["entries"]),
                "input_tokens": sum(u["input_tokens"] or 0 for u in log["usage"]),
                "output_tokens": sum(u["output_tokens"] or 0 for u in log["usage"]),
                "cost_usd": sum(u["cost_usd"] or 0 for u in log["usage"]),
                # A call whose cost was never reported still counts against the limit.
                "unsettled_usd": sum(u["reserved_usd"] for u in log["usage"] if not u["cost_usd"]),
            }
        )
        record = {
            "at": datetime.now(UTC).isoformat(timespec="seconds"),
            "provider": h.settings.ai_provider.value,
            "model": h.settings.ai_model,
            "prompt_version": PROMPT_VERSION,
            "limit_usd": limit,
            "results": results,
        }
        folder = ROOT / "var"
        folder.mkdir(exist_ok=True)
        (folder / "live-agent.json").write_text(json.dumps(record, indent=2) + "\n")
        print(json.dumps(results[-1]))
        if report["failure_category"] in ("budget_exhausted", "ai_paused"):
            break
    assert [r["status"] for r in results] == ["passed"] * len(CASES), results
