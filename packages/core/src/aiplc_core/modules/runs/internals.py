"""A ladder's internal values, recorded for display only (ADR-0019, docs/specs/internal-values.md).

Nothing here takes part in a verdict. The record is collected beside the trace; if it breaks a
rule it is dropped and logged, and the run goes on. A run without a record is normal: programs
written in ST have none, and neither do runs from before this was added.
"""

from __future__ import annotations

import gzip
import json
import uuid
from collections.abc import Sequence
from itertools import pairwise
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.errors import NotFoundError
from aiplc_core.kernel.logging import get_logger
from aiplc_core.modules.runs.limits import (
    MAX_INTERNAL_CELLS,
    MAX_INTERNAL_READS,
    MAX_LIVE_VALUES,
)
from aiplc_core.modules.runs.models import RunInternalValues
from aiplc_ladder import LadderModel, value_names
from aiplc_plc.debug import WatchedVariable, watched_variables
from aiplc_simulator.driver.protocol import Internals, WatchItem

log = get_logger("aiplc.runs.internals")

NOT_FOUND = "No internal values were recorded for this scenario."


class InternalValue(BaseModel):
    """One value of the ladder at every read."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(description="As the ladder reads it: a tag, a variable, `T1.Q`, `C1.CV`.")
    type: Literal["BOOL", "INT", "TIME"] = Field(description="TIME values are milliseconds.")
    values: list[bool | int] = Field(description="One value per entry of `t_ms`.")


class InternalValues(BaseModel):
    """`internal-values.v1`: what the PLC held inside while a scenario ran. For display only."""

    model_config = ConfigDict(extra="forbid")

    version: Literal[1]
    scenario: str
    t_ms: list[int] = Field(description="When each read was made, on the scenario's clock.")
    values: list[InternalValue]


def watch_list(ladder: dict[str, Any] | None, files: dict[str, str]) -> list[WatchItem]:
    """The variables to record for a program, from its ladder and the compiler's debug map."""
    if ladder is None:
        return []
    names = value_names(LadderModel.model_validate(ladder))
    return [_item(found) for found in watched_variables(files.get("debug-map.json", ""), names)]


def _item(found: WatchedVariable) -> WatchItem:
    return WatchItem(name=found.name, type=found.type, array=found.array, element=found.element)


class InternalsCollector:
    """One scenario's record as the driver sends it."""

    def __init__(self, watch: Sequence[WatchItem], scenario: str, *, step_ms: int) -> None:
        self._types = {item.name: item.type for item in watch}
        self._scenario = scenario
        self._step_ms = step_ms
        self._t: list[int] = []
        self._values: dict[str, list[bool | int]] = {name: [] for name in self._types}
        self._dropped = False
        self._live_at = 0
        #: Each value as the live view has it.
        self._live: dict[str, bool | int] = {}

    def add(self, message: Internals, *, live_every_ms: int) -> dict[str, Any] | None:
        """Keep a chunk; returns what the live view gets of it, thinned to ``live_every_ms``."""
        if self._dropped:
            return None
        problem = self._problem(message)
        if problem is not None:
            log.warning("run.internals_dropped", scenario=self._scenario, reason=problem)
            self._dropped = True
            return None
        self._t += message.t_ms
        for name, values in message.values.items():
            self._values[name] += values
        picked: list[int] = []
        for i, t in enumerate(message.t_ms):
            if t >= self._live_at:
                picked.append(i)
                # Reads come a few milliseconds early or late: half a step keeps the rate even.
                self._live_at = t + live_every_ms - self._step_ms // 2
        if not picked:
            return None
        return {
            "scenario": self._scenario,
            "t_ms": [message.t_ms[i] for i in picked],
            "values": self._changes(message, picked),
        }

    def _changes(self, message: Internals, picked: list[int]) -> dict[str, list[bool | int]]:
        """What changed since the last live event: most values do not (spec section 5)."""
        changed: dict[str, list[bool | int]] = {}
        for name in list(self._types)[:MAX_LIVE_VALUES]:
            values = [message.values[name][i] for i in picked]
            if len(set(values)) > 1:
                changed[name] = values
            elif self._live.get(name) != values[0]:
                changed[name] = values[:1]
            self._live[name] = values[-1]
        return changed

    def _problem(self, message: Internals) -> str | None:
        if message.scenario != self._scenario:
            return "another scenario"
        if message.values.keys() != self._types.keys():
            return "other values than asked for"
        times = [*self._t[-1:], *message.t_ms]
        if any(b <= a for a, b in pairwise(times)):
            return "times out of order"
        for name, values in message.values.items():
            is_bool = self._types[name] == "BOOL"
            if len(values) != len(message.t_ms):
                return "columns differ in length"
            if any(isinstance(value, bool) != is_bool for value in values):
                return "a value of another type"
        reads = len(self._t) + len(message.t_ms)
        if reads > MAX_INTERNAL_READS or reads * len(self._types) > MAX_INTERNAL_CELLS:
            return "larger than the bound"
        return None

    def text(self) -> str | None:
        """The record as JSON, or None when there is nothing to keep."""
        if self._dropped or not self._t:
            return None
        document = {
            "version": 1,
            "scenario": self._scenario,
            "t_ms": self._t,
            "values": [
                {"name": name, "type": kind, "values": self._values[name]}
                for name, kind in self._types.items()
            ],
        }
        return json.dumps(document, separators=(",", ":"))


class InternalValuesStore:
    async def save(
        self,
        db: AsyncSession,
        *,
        run_id: uuid.UUID,
        organization_id: uuid.UUID,
        scenario_id: str,
        text: str,
    ) -> None:
        """Add a record to the caller's transaction. A refused record is logged and left out."""
        raw = text.encode("utf-8")
        data = gzip.compress(raw, compresslevel=6, mtime=0)
        try:
            async with db.begin_nested():
                db.add(
                    RunInternalValues(
                        run_id=run_id,
                        scenario_id=scenario_id,
                        organization_id=organization_id,
                        size_bytes=len(raw),
                        compressed_bytes=len(data),
                        data=data,
                    )
                )
        except Exception:
            log.exception("run.internals_not_stored", run_id=str(run_id), scenario=scenario_id)

    async def load_gzip(self, db: AsyncSession, run_id: uuid.UUID, scenario_id: str) -> bytes:
        data = await db.scalar(
            select(RunInternalValues.data)
            .where(RunInternalValues.run_id == run_id)
            .where(RunInternalValues.scenario_id == scenario_id)
        )
        if data is None:
            raise NotFoundError(NOT_FOUND)
        return data
