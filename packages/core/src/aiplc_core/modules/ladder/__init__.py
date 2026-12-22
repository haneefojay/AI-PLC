"""Ladder module: validating and compiling ladder models through ``aiplc_ladder``
(docs/specs/ladder-model.md). This file is its public interface (ADR-0017 rule 2).

It knows nothing about projects, programs or specifications: the runs module stores ladder
programs, and the agent module checks its own output against the confirmed I/O.
"""

from aiplc_core.modules.ladder.api import router
from aiplc_core.modules.ladder.schemas import LadderBody, RungLinesOut
from aiplc_core.modules.ladder.service import compile_model

__all__ = ["LadderBody", "RungLinesOut", "compile_model", "router"]
