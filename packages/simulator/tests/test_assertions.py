"""The assertion language: parsing, rendering and evaluation on samples (plant-format.md §7)."""

from __future__ import annotations

import pytest

from aiplc_simulator.assertions import (
    AssertionSyntaxError,
    Samples,
    evaluate,
    parse_assertion,
    render,
    signals_in,
)
from aiplc_simulator.assertions.language import (
    After,
    Always,
    AlwaysBefore,
    And,
    Compare,
    Const,
    Eventually,
    Holds,
    Never,
    Not,
    Once,
    Or,
    Signal,
    parse_duration_ms,
)

STEP = 50


def samples(**columns: list[bool | int | float]) -> Samples:
    counts = {len(values) for values in columns.values()}
    assert len(counts) == 1
    return Samples(values=columns, count=counts.pop(), step_ms=STEP)


def bits(text: str) -> list[bool | int | float]:
    return [char == "1" for char in text]


# --- parsing -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "tree"),
    [
        ("always(MOTOR)", Always(Signal("MOTOR"))),
        ("never(P1_FEED and T2_HIGH)", Never(And((Signal("P1_FEED"), Signal("T2_HIGH"))))),
        (
            "eventually(MOTOR, within: 2 s) after START_PB",
            Eventually(Signal("MOTOR"), 2000, Signal("START_PB")),
        ),
        ("eventually(T1.overflow, within: 500ms)", Eventually(Signal("T1.overflow"), 500)),
        (
            "after(ESTOP, within: 150ms) not MOTOR and not PUMP",
            After(Signal("ESTOP"), 150, And((Not(Signal("MOTOR")), Not(Signal("PUMP"))))),
        ),
        (
            "ALWAYS(T1.level_pct < 95 OR NOT INLET)",
            Always(Or((Compare("<", Signal("T1.level_pct"), Const(95.0)), Not(Signal("INLET"))))),
        ),
        ("never(LEVEL >= 9000)", Never(Compare(">=", Signal("LEVEL"), Const(9000.0)))),
        ("always(MOTOR = TRUE)", Always(Compare("=", Signal("MOTOR"), Const(True)))),
        (
            "never((A or B) and C)",
            Never(And((Or((Signal("A"), Signal("B"))), Signal("C")))),
        ),
    ],
)
def test_parses(text: str, tree: object) -> None:
    assert parse_assertion(text) == tree


def test_precedence_not_binds_tighter_than_and_than_or() -> None:
    assert parse_assertion("always(not A and B or C)") == Always(
        Or((And((Not(Signal("A")), Signal("B"))), Signal("C")))
    )


@pytest.mark.parametrize(
    ("text", "position"),
    [
        ("sometimes(MOTOR)", 0),
        ("always(MOTOR", 12),
        ("always(MOTOR) extra", 14),
        ("eventually(MOTOR, within 2s)", 25),
        ("eventually(MOTOR, within: soon)", 26),
        ("always(MOTOR $ PUMP)", 13),
        ("always(and)", 7),
        ("after(ESTOP, within: 1s)", 24),
    ],
)
def test_syntax_errors_name_the_position(text: str, position: int) -> None:
    with pytest.raises(AssertionSyntaxError) as raised:
        parse_assertion(text)
    assert raised.value.position == position


@pytest.mark.parametrize(
    ("text", "ms"), [("150ms", 150), ("2s", 2000), ("2 s", 2000), ("1.5s", 1500), ("1m", 60000)]
)
def test_durations(text: str, ms: int) -> None:
    assert parse_duration_ms(text) == ms


@pytest.mark.parametrize(
    "text",
    [
        "always(MOTOR)",
        "never(P1_FEED and T2_HIGH)",
        "eventually(MOTOR, within: 2s) after START_PB",
        "eventually(T1.overflow, within: 150ms)",
        "after(ESTOP, within: 150ms) not MOTOR and not PUMP",
        "always(T1.level_pct < 95 or not INLET)",
        "never((A or B) and C)",
        "always(not (A and B))",
        "always(MOTOR = TRUE)",
        "after(not ESTOP, within: 150ms) not MOTOR until START_PB",
    ],
)
def test_render_round_trips(text: str) -> None:
    tree = parse_assertion(text)
    assert render(tree) == text
    assert parse_assertion(render(tree)) == tree


def test_signals_in() -> None:
    tree = parse_assertion("after(ESTOP, within: 1s) not MOTOR and T1.level_pct < 90")
    assert signals_in(tree) == {"ESTOP", "MOTOR", "T1.level_pct"}


def test_always_before_renders_its_window() -> None:
    assert render(AlwaysBefore(Not(Signal("M")), 2000)) == "always(not M) before 2s"
    assert render(AlwaysBefore(Not(Signal("M")), None)) == "always(not M)"


# --- evaluation --------------------------------------------------------------------------------


def test_always_reports_each_failing_run() -> None:
    outcome = evaluate(parse_assertion("always(A)"), samples(A=bits("1100111001")))
    assert outcome.status == "failed"
    assert outcome.checks == 1
    assert [(w.start_ms, w.end_ms) for w in outcome.failures] == [(100, 200), (350, 450)]


def test_never_passes_and_fails() -> None:
    assert (
        evaluate(parse_assertion("never(A and B)"), samples(A=bits("1100"), B=bits("0011"))).status
        == "passed"
    )
    outcome = evaluate(parse_assertion("never(A and B)"), samples(A=bits("1110"), B=bits("0011")))
    assert [(w.start_ms, w.end_ms) for w in outcome.failures] == [(100, 150)]


def test_comparisons_use_numeric_values() -> None:
    data = samples(LEVEL=[10, 50, 96, 40])
    outcome = evaluate(parse_assertion("always(LEVEL < 95)"), data)
    assert [(w.start_ms, w.end_ms) for w in outcome.failures] == [(100, 150)]
    assert evaluate(parse_assertion("always(LEVEL <> 0)"), data).status == "passed"


def test_eventually_after_checks_every_rising_edge() -> None:
    #                  index: 0123456789
    data = samples(Q=bits("0100001000"), P=bits("0001000000"))
    outcome = evaluate(parse_assertion("eventually(P, within: 100ms) after Q"), data)
    # Edge at 1 is satisfied at 3 (t = 150 ≤ 50 + 100); edge at 6 never sees P.
    assert outcome.checks == 2
    assert [(w.start_ms, w.end_ms, w.message) for w in outcome.failures] == [
        (300, 450, "did not happen within 100 ms")
    ]


def test_eventually_fails_when_the_trace_ends_first() -> None:
    data = samples(Q=bits("00001"), P=bits("00000"))
    outcome = evaluate(parse_assertion("eventually(P, within: 1s) after Q"), data)
    assert outcome.status == "failed"
    assert outcome.failures[0].message == "the trace ended before the deadline"
    assert (outcome.failures[0].start_ms, outcome.failures[0].end_ms) == (200, 250)


def test_eventually_without_trigger_checks_from_the_start() -> None:
    assert (
        evaluate(parse_assertion("eventually(P, within: 100ms)"), samples(P=bits("0010"))).status
        == "passed"
    )
    assert (
        evaluate(parse_assertion("eventually(P, within: 50ms)"), samples(P=bits("0010"))).status
        == "failed"
    )


def test_a_trigger_true_at_the_first_sample_is_an_edge() -> None:
    outcome = evaluate(
        parse_assertion("eventually(P, within: 50ms) after Q"),
        samples(Q=bits("1100"), P=bits("0000")),
    )
    assert outcome.checks == 1
    assert outcome.status == "failed"


def test_after_requires_the_condition_from_the_deadline_while_triggered() -> None:
    #                  index: 0123456789
    data = samples(Q=bits("0111111000"), P=bits("0001111111"))
    assert evaluate(parse_assertion("after(Q, within: 100ms) P"), data).status == "passed"
    late = samples(Q=bits("0111111000"), P=bits("0000111111"))
    outcome = evaluate(parse_assertion("after(Q, within: 100ms) P"), late)
    assert [(w.start_ms, w.end_ms) for w in outcome.failures] == [(150, 200)]


def test_after_fails_when_the_condition_lapses_while_triggered() -> None:
    data = samples(Q=bits("0111111000"), P=bits("0001101111"))
    outcome = evaluate(parse_assertion("after(Q, within: 100ms) P"), data)
    assert [(w.start_ms, w.end_ms) for w in outcome.failures] == [(250, 300)]


def test_after_rounds_the_deadline_up_to_a_sample() -> None:
    # 120 ms after the edge at index 1 (t = 50) is t = 170: the first sample checked is index 4.
    data = samples(Q=bits("0111111"), P=bits("0000111"))
    assert evaluate(parse_assertion("after(Q, within: 120ms) P"), data).status == "passed"


def test_after_with_a_trigger_shorter_than_the_deadline_has_nothing_to_check() -> None:
    data = samples(Q=bits("0110000"), P=bits("0000000"))
    outcome = evaluate(parse_assertion("after(Q, within: 150ms) P"), data)
    assert outcome.status == "passed"
    assert outcome.checks == 1


def test_always_before_only_checks_its_window() -> None:
    data = samples(M=bits("0000110"))
    assert evaluate(AlwaysBefore(Not(Signal("M")), 200), data).status == "passed"
    outcome = evaluate(AlwaysBefore(Not(Signal("M")), 250), data)
    assert [(w.start_ms, w.end_ms) for w in outcome.failures] == [(200, 250)]
    assert evaluate(AlwaysBefore(Not(Signal("M")), None), data).status == "failed"


def test_an_empty_trace_never_passes() -> None:
    assert (
        evaluate(parse_assertion("always(TRUE)"), Samples(values={}, count=0, step_ms=STEP)).status
        == "failed"
    )


def test_after_until_ends_the_check_when_the_release_holds() -> None:
    #                         index: 0123456789
    data = samples(Q=bits("1111111111"), P=bits("1110000000"), R=bits("0001000000"))
    tree = parse_assertion("after(Q, within: 0ms) P until R")
    assert tree == After(Signal("Q"), 0, Signal("P"), Signal("R"))
    assert evaluate(tree, data).status == "passed"
    assert evaluate(parse_assertion("after(Q, within: 0ms) P"), data).status == "failed"


def test_after_until_still_fails_before_the_release() -> None:
    data = samples(Q=bits("1111111111"), P=bits("1101000000"), R=bits("0000100000"))
    outcome = evaluate(parse_assertion("after(Q, within: 0ms) P until R"), data)
    assert [(w.start_ms, w.end_ms) for w in outcome.failures] == [(100, 150)]


# --- once and holds (added in B7) --------------------------------------------------------------


def judge(text: str, **columns: str) -> tuple[str, int, list[tuple[int, int]]]:
    data: dict[str, list[bool | int | float]] = {k: bits(v) for k, v in columns.items()}
    outcome = evaluate(parse_assertion(text), samples(**data))
    windows = [(f.start_ms // STEP, f.end_ms // STEP) for f in outcome.failures]
    return outcome.status, outcome.checks, windows


@pytest.mark.parametrize(
    ("text", "tree"),
    [
        (
            "once(START, within: 6s) not MOTOR until START",
            Once(Signal("START"), 6000, Not(Signal("MOTOR")), Signal("START")),
        ),
        ("once(A, within: 1s) B", Once(Signal("A"), 1000, Signal("B"))),
        (
            "holds(AIR, for: 2900ms) after AIR until not ESTOP",
            Holds(Signal("AIR"), 2900, Signal("AIR"), Not(Signal("ESTOP"))),
        ),
        ("holds(P, for: 1s) after Q", Holds(Signal("P"), 1000, Signal("Q"))),
    ],
)
def test_once_and_holds_parse_and_render(text: str, tree: object) -> None:
    parsed = parse_assertion(text)
    assert parsed == tree
    assert render(parsed) == text
    assert signals_in(parsed) == {
        word for word in text.replace("(", " ").replace(",", " ").split() if word.isupper()
    }


def test_the_new_words_still_work_as_tags() -> None:
    assert signals_in(parse_assertion("always(ONCE or HOLDS and FOR)")) == {"ONCE", "HOLDS", "FOR"}


@pytest.mark.parametrize(
    "text",
    [
        "once(A) B",
        "once(A, for: 1s) B",
        "holds(A, for: 1s)",
        "holds(A, within: 1s) after B",
        "holds(A, for: 1s) B",
    ],
)
def test_malformed_once_and_holds_are_refused(text: str) -> None:
    with pytest.raises(AssertionSyntaxError):
        parse_assertion(text)


def test_once_checks_after_a_short_press_where_after_checks_nothing() -> None:
    columns = {"S": "0110000000", "M": "0011111000"}
    assert judge("after(S, within: 200ms) not M", **columns) == ("passed", 1, [])
    assert judge("once(S, within: 200ms) not M", **columns) == ("failed", 1, [(5, 7)])
    assert judge("once(S, within: 300ms) not M", **columns) == ("passed", 1, [])


def test_once_ends_when_until_becomes_true_again() -> None:
    # The second press restarts the motor: its own window begins, the first one is over.
    columns = {"S": "0110001100", "M": "0011000111"}
    assert judge("once(S, within: 150ms) not M until S", **columns) == ("failed", 2, [(9, 10)])
    assert judge("once(S, within: 200ms) not M until S", **columns) == ("passed", 2, [])


def test_once_past_the_end_of_the_trace_has_nothing_to_check() -> None:
    assert judge("once(S, within: 1s) not M", S="0001", M="1111") == ("passed", 1, [])


def test_holds_is_a_minimum_time() -> None:
    assert judge("holds(A, for: 150ms) after A", A="0111000") == ("passed", 1, [])
    assert judge("holds(A, for: 200ms) after A", A="0111000") == ("failed", 1, [(4, 5)])


def test_holds_is_cut_short_by_until() -> None:
    columns = {"A": "0110000000", "E": "1110001111"}
    text = "holds(A, for: 300ms) after A until not E"
    assert judge(text, **columns) == ("passed", 1, [])
    # until must become true after the trigger: an E-stop already pressed excuses nothing.
    assert judge(text, A="0110000000", E="0000000000") == ("failed", 1, [(3, 7)])


def test_holds_that_the_trace_cuts_off_is_not_a_pass() -> None:
    assert judge("holds(A, for: 200ms) after A", A="000011") == ("failed", 1, [(4, 6)])
    assert judge("holds(A, for: 100ms) after A", A="000011") == ("passed", 1, [])
