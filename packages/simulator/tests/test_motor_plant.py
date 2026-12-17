from aiplc_simulator.motor_plant import INPUTS, OUTPUTS, MotorTestPlant


def test_io_map_matches_the_documented_addresses() -> None:
    assert INPUTS == {"START_PB": 0, "STOP_PB": 1, "ESTOP": 2, "RUN_FB": 3}
    assert OUTPUTS == {"MOTOR": 0, "FAULT": 1}


def test_run_feedback_follows_the_contactor_after_the_delay() -> None:
    plant = MotorTestPlant(feedback_delay_s=0.1)
    plant.image.coils[OUTPUTS["MOTOR"]] = True
    plant.step(0.05)
    assert plant.image.discrete_inputs[INPUTS["RUN_FB"]] is False
    plant.step(0.05)
    assert plant.image.discrete_inputs[INPUTS["RUN_FB"]] is True
    plant.image.coils[OUTPUTS["MOTOR"]] = False
    plant.step(0.01)
    assert plant.image.discrete_inputs[INPUTS["RUN_FB"]] is False


def test_unhealthy_motor_never_confirms() -> None:
    plant = MotorTestPlant(feedback_delay_s=0.1, feedback_healthy=False)
    plant.image.coils[OUTPUTS["MOTOR"]] = True
    plant.step(1.0)
    assert plant.image.discrete_inputs[INPUTS["RUN_FB"]] is False


def test_operator_inputs() -> None:
    plant = MotorTestPlant()
    plant.set_input("START_PB", True)
    plant.set_input("ESTOP", True)
    assert plant.image.discrete_inputs[:4] == [True, False, True, False]
    assert plant.output("MOTOR") is False
