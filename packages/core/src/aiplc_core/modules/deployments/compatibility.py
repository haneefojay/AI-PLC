"""Whether a run can be deployed to a target (docs/specs/deploy-protocol.md section 2)."""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

from aiplc_core.modules.runs import ProgramVersion, Run, RunStatus
from aiplc_ladder import outline
from aiplc_simulator.errors import PlantNotFoundError
from aiplc_simulator.loader import Plant
from aiplc_simulator.registry import PlantRegistry
from aiplc_simulator.target import TargetProfile, estop_problems, io_problems


class Reason(StrEnum):
    RUN_NOT_PASSED = "run_not_passed"
    WRONG_PLANT = "wrong_plant"
    PLANT_CHANGED = "plant_changed"
    SCRIPTED_PROGRAM = "scripted_program"
    IO_MISMATCH = "io_mismatch"
    ESTOP_NOT_FAIL_SAFE = "estop_not_fail_safe"
    BLANK_VALUES = "blank_values"


@dataclass(frozen=True)
class Problem:
    reason: Reason
    message: str

    def detail(self) -> dict[str, str]:
        return {"reason": self.reason.value, "message": self.message}


def hardware_plant(plants: PlantRegistry, plant_id: str) -> Plant | None:
    """The repository plant that stands for hardware, or None.

    A plant with scaled times is not one: another plant says it is the same with real times.
    """
    try:
        plant = plants.get(plant_id)
    except PlantNotFoundError:
        return None
    scaled = {other.spec.rig_time_of for other in plants.plants()}
    return None if plant.id in scaled else plant


def _program_problems(program: ProgramVersion, plant: Plant) -> list[Problem]:
    found = outline(program.source)
    if found is None:
        message = "The program's name and addresses cannot be read."
        return [Problem(Reason.IO_MISMATCH, message)]
    known = {point.iec_location for point in plant.spec.io}
    return [
        Problem(Reason.IO_MISMATCH, f"The program uses {address}, which the target does not have.")
        for address in sorted(found.addresses - known)
    ]


def problems(
    run: Run, program: ProgramVersion, profile: TargetProfile, plants: PlantRegistry
) -> list[Problem]:
    found: list[Problem] = []
    if run.status != RunStatus.PASSED:
        found.append(Problem(Reason.RUN_NOT_PASSED, "The run did not pass."))
    if program.scripted is not False:
        message = "The scripted model of development wrote this program, not an engineer or an AI."
        if program.scripted is None:
            message = "It is not recorded which model wrote this program."
        found.append(Problem(Reason.SCRIPTED_PROGRAM, message))
    plant = hardware_plant(plants, profile.plant)
    if run.verification_level == "composed_plant" or run.plant_id != profile.plant or plant is None:
        found.append(
            Problem(
                Reason.WRONG_PLANT,
                f"The program was verified on {run.plant_id!r}. This target needs a run that passed"
                f" on {profile.plant!r}.",
            )
        )
    elif run.plant_version != plant.version:
        found.append(
            Problem(Reason.PLANT_CHANGED, "The plant changed since the run. Verify it again.")
        )
    if plant is not None:
        found += [Problem(Reason.IO_MISMATCH, text) for text in io_problems(profile, plant)]
        found += _program_problems(program, plant)
        found += [Problem(Reason.ESTOP_NOT_FAIL_SAFE, text) for text in estop_problems(plant)]
    blank = profile.blank_values()
    if blank and profile.board.type != "simulated":
        named = ", ".join(blank[:3]) + (f" and {len(blank) - 3} more" if len(blank) > 3 else "")
        message = f"The target's profile has blank values: {named}."
        found.append(Problem(Reason.BLANK_VALUES, message))
    return found
