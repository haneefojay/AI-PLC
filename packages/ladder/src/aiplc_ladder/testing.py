"""A ladder interpreter for tests: the evaluation rules of ``ladder-model.md`` section 2.

It runs a model scan by scan without a compiler or a runtime. The integration suite compares it
with the compiled ST, and the shared vectors for the renderer's power flow come from it. It never
replaces the real runtime for verification.
"""

from __future__ import annotations

import operator
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from aiplc_ladder import st_block
from aiplc_ladder.building import Doc, point
from aiplc_ladder.models import (
    Block,
    Compare,
    Contact,
    LadderModel,
    Logic,
    LogicRung,
    Move,
    Series,
    StRung,
    Timer,
    UpCounter,
    blocks,
)
from aiplc_ladder.validator import parse_ladder

Value = bool | int
_COMPARE: dict[str, Callable[[int, int], bool]] = {
    "=": operator.eq,
    "<>": operator.ne,
    "<": operator.lt,
    "<=": operator.le,
    ">": operator.gt,
    ">=": operator.ge,
}


@dataclass
class _State:
    previous: bool = False
    phase: int = 0
    started: int = 0


class LadderInterpreter:
    """Holds the values of a valid model between scans."""

    def __init__(self, model: LadderModel) -> None:
        self.model = model
        self.values: dict[str, Value] = {p.tag: False if p.type == "BOOL" else 0 for p in model.io}
        for variable in model.variables:
            default: Value = False if variable.type == "BOOL" else 0
            self.values[variable.name] = default if variable.initial is None else variable.initial
        self.values.update({time.name: time.value_ms for time in model.times})
        self._states: dict[str, _State] = {}
        for _, _, block in blocks(model):
            self._states[block.name] = _State()
            self.values[f"{block.name}.Q"] = False
            self.values[f"{block.name}.{'ET' if isinstance(block, Timer) else 'CV'}"] = 0
        #: The power that reached the end of each logic rung's conditions in the last scan.
        self.power: dict[str, bool] = {}

    def scan(self, inputs: Mapping[str, Value], now_ms: int) -> dict[str, Value]:
        """Run one scan at ``now_ms`` and return the outputs."""
        for tag in (p.tag for p in self.model.io if p.direction == "input"):
            if tag in inputs:
                self.values[tag] = inputs[tag]
        for rung in self.model.rungs:
            if isinstance(rung, StRung):
                self._st(rung)
            else:
                self._logic_rung(rung, now_ms)
        return {p.tag: self.values[p.tag] for p in self.model.io if p.direction == "output"}

    def passes(self, logic: Logic) -> bool:
        """Whether an element passes power with the current values."""
        if isinstance(logic, Contact):
            return bool(self.values[logic.tag]) == (logic.type == "no")
        if isinstance(logic, Compare):
            return _COMPARE[logic.op](int(self.values[logic.left]), self._int(logic.right))
        found = (self.passes(item) for item in logic.items)
        return all(found) if isinstance(logic, Series) else any(found)

    def _int(self, value: str | int) -> int:
        return int(self.values[value]) if isinstance(value, str) else value

    def _st(self, rung: StRung) -> None:
        for assignment in st_block.parse(rung.st):
            self.values[assignment.target] = st_block.evaluate(assignment.value, self._int)

    def _logic_rung(self, rung: LogicRung, now: int) -> None:
        power = True if rung.logic is None else self.passes(rung.logic)
        self.power[rung.id] = power
        if rung.block is not None:
            power = self._block(rung.block, power, now)
        for output in rung.outputs:
            if isinstance(output, Move):
                if power:
                    self.values[output.tag] = self._int(output.value)
            elif output.type == "coil":
                self.values[output.tag] = power
            elif power:
                self.values[output.tag] = output.type == "set"

    def _block(self, block: Block, power: bool, now: int) -> bool:
        state = self._states[block.name]
        name = block.name
        if isinstance(block, Timer):
            output, elapsed = _TIMERS[block.type](state, power, now, self._int(block.preset_ms))
            if output is not None:
                self.values[f"{name}.Q"] = output
            if elapsed is not None:
                self.values[f"{name}.ET"] = elapsed
        else:
            count = int(self.values[f"{name}.CV"])
            rising = power and not state.previous
            if isinstance(block, UpCounter):
                count = 0 if self.passes(block.reset) else min(count + rising, block.preset)
                self.values[f"{name}.Q"] = count >= block.preset
            else:
                count = block.preset if self.passes(block.load) else max(count - rising, 0)
                self.values[f"{name}.Q"] = count <= 0
            self.values[f"{name}.CV"] = count
        state.previous = power
        return bool(self.values[f"{name}.Q"])


type _TimerResult = tuple[bool | None, int | None]


def _running(state: _State, now: int, preset: int) -> tuple[bool, int]:
    """Whether the preset has passed, and the elapsed time (never above the preset)."""
    if now - state.started >= preset:
        state.phase = 2
        return True, preset
    return False, now - state.started


def _ton(state: _State, power: bool, now: int, preset: int) -> _TimerResult:
    if not power:
        state.phase = 0
        return False, 0
    if state.phase == 0:
        state.phase, state.started = 1, now
        return False, None
    if state.phase == 1:
        return _running(state, now, preset)
    return None, None


def _tof(state: _State, power: bool, now: int, preset: int) -> _TimerResult:
    if power:
        state.phase = 0
        return True, 0
    if state.phase == 0 and state.previous:
        state.phase, state.started = 1, now
        return None, None
    if state.phase == 1:
        done, elapsed = _running(state, now, preset)
        return not done, elapsed
    return None, None


def _tp(state: _State, power: bool, now: int, preset: int) -> _TimerResult:
    output: bool | None = None
    elapsed: int | None = None
    if state.phase == 0 and power and not state.previous:
        state.phase, state.started, output = 1, now, True
    elif state.phase == 1:
        done, elapsed = _running(state, now, preset)
        output = not done
    if state.phase == 2 and not power:
        state.phase, elapsed = 0, 0
    return output, elapsed


_TIMERS: dict[str, Callable[[_State, bool, int, int], _TimerResult]] = {
    "ton": _ton,
    "tof": _tof,
    "tp": _tp,
}


# --- A program frame for tests ---

#: A small program frame: every kind of tag and variable once or twice.
IO = [
    point("A", 0),
    point("B", 1),
    point("C", 2),
    point("LEVEL", 0, type="INT"),
    point("Y", 0, "output"),
    point("Z", 1, "output"),
    point("VALVE", 0, "output", "INT"),
    point("HMI", 1, "output", "INT", **{"class": "indicator"}),
]
VARIABLES = [
    {"name": "S1", "type": "BOOL"},
    {"name": "S2", "type": "BOOL"},
    {"name": "N", "type": "INT"},
    {"name": "K", "type": "INT"},
]


def sample_document(*rungs: Doc, **changes: Any) -> Doc:
    return {
        "version": 1,
        "name": "test_program",
        "io": IO,
        "variables": VARIABLES,
        "rungs": list(rungs),
        **changes,
    }


def sample(*rungs: Doc, **changes: Any) -> LadderModel:
    return parse_ladder(sample_document(*rungs, **changes))
