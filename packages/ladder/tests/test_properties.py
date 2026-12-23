"""Properties of every valid ladder model, checked on random models (B6 Definition of Done 4).

The unit part needs nothing. The ``integration`` part proves on the pinned STruC++ that every such
model compiles, and that the compiled program behaves exactly as the evaluation rules say.
"""

from __future__ import annotations

import json
import shutil
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from random import Random
from typing import Any

import pytest
from hypothesis import HealthCheck, Phase, given, settings
from hypothesis import strategies as hs
from jsonschema import Draft202012Validator

from aiplc_core.kernel.config import Settings
from aiplc_ladder import LadderModel, compile_ladder, parse_ladder, st_block, validate
from aiplc_ladder.building import Doc, nc, no, point, rung, timer
from aiplc_ladder.testing import LadderInterpreter, Value
from aiplc_plc.compiler import CompilerService
from aiplc_plc.sandbox import DockerContainerRunner

SCHEMA = Path(__file__).parents[3] / "schemas/ladder.schema.json"
BOOL_IN = ["START_PB", "STOP_PB", "LS_HIGH", "A__B", "END_"]
INT_IN = ["LEVEL", "TEMP"]
BOOL_OUT = ["PUMP", "VALVE", "LAMP"]
BOOL_VAR = [f"STEP_{i}" for i in range(6)]
INT_VAR = [f"VALUE_{i}" for i in range(4)]
MATHS_VAR = ["SCALED_0", "SCALED_1", "LEVEL_HMI"]
BLOCK_KINDS = ["ton", "tof", "tp", "ctu", "ctd"]
NAMED_TIMES = {"SETTLE_TIME": 86_400_000, "PULSE_TIME": 1, "MIX_TIME": 60}
Draw = Callable[[hs.SearchStrategy[Any]], Any]

int16 = hs.integers(-32768, 32767)
text = hs.text(
    hs.characters(exclude_categories=["Cs"], exclude_characters="\0"), min_size=1, max_size=200
)


def _logic(bools: list[str], ints: list[str], times: list[str]) -> hs.SearchStrategy[Doc]:
    operators = hs.sampled_from(["=", "<>", "<", "<=", ">", ">="])
    leaves = [
        hs.sampled_from(bools).map(no),
        hs.sampled_from(bools).map(nc),
        hs.builds(_compare, hs.sampled_from(ints), operators, int16 | hs.sampled_from(ints)),
    ]
    if times:
        leaves.append(
            hs.builds(
                _compare,
                hs.sampled_from(times),
                operators,
                hs.integers(0, 86_400_000) | hs.sampled_from([*NAMED_TIMES]),
            )
        )

    def branch(children: hs.SearchStrategy[Doc]) -> hs.SearchStrategy[Doc]:
        kinds = hs.sampled_from(["series", "parallel"])
        items = hs.lists(children, min_size=1, max_size=4)
        return hs.fixed_dictionaries({"type": kinds, "items": items})

    return hs.recursive(hs.one_of(leaves), branch, max_leaves=10).filter(lambda e: _depth(e) <= 8)


def _compare(left: str, op: str, right: str | int) -> Doc:
    return {"type": "compare", "op": op, "left": left, "right": right}


def _depth(element: Doc) -> int:
    return 1 + max(map(_depth, element["items"])) if "items" in element else 0


def _pair(shape: str) -> Callable[[str, str | int], str]:
    return lambda left, right: shape.format(left, right)


def _maths(draw: Draw, names: list[str]) -> str:
    """An expression that cannot leave the INT range, whatever it computes inside."""

    def larger(e: hs.SearchStrategy[str]) -> hs.SearchStrategy[str]:
        divisor = hs.integers(1, 999)
        return hs.one_of(
            hs.builds(_pair("({} + {})"), e, e),
            hs.builds(_pair("({} - {})"), e, e),
            hs.builds(_pair("({} / {})"), e, divisor),
            hs.builds(_pair("({} MOD (-{}))"), e, divisor),
            hs.builds(_pair("({} * {})"), e, hs.integers(-9, 9)),
            hs.builds(_pair("MIN({}, -{})"), e, e),
            hs.builds(_pair("MAX({}, {})"), e, e),
            hs.builds(_pair("ABS({}){}"), e, hs.just("")),
        )

    small = hs.sampled_from(names).map("({} / 7)".format) | hs.integers(-99, 99).map(str)
    return f"LIMIT(-32768, {draw(hs.recursive(small, larger, max_leaves=6))}, 32767)"


@hs.composite
def models(
    draw: Draw, presets: hs.SearchStrategy[int] | None = None, least: int = 1
) -> LadderModel:
    """A valid model with every element, built so that no rule of section 3 is broken."""
    count: int = draw(hs.integers(least, 12))
    kinds: list[str | None] = [draw(hs.none() | hs.sampled_from(BLOCK_KINDS)) for _ in range(count)]
    timers = [f"T{i}" for i, kind in enumerate(kinds) if kind in ("ton", "tof", "tp")]
    counters = [f"T{i}" for i, kind in enumerate(kinds) if kind in ("ctu", "ctd")]
    bools = [*BOOL_IN, *BOOL_OUT, *BOOL_VAR, *(f"{name}.Q" for name in [*timers, *counters])]
    ints = [*INT_IN, *INT_VAR, *MATHS_VAR, "SPEED", *(f"{name}.CV" for name in counters)]
    logic = _logic(bools, ints, [f"{name}.ET" for name in timers])
    # Each BOOL is driven either by one normal coil or by set and reset coils on any rungs.
    normal = draw(hs.lists(hs.sampled_from([*BOOL_OUT, *BOOL_VAR]), unique=True))
    latched = [name for name in [*BOOL_OUT, *BOOL_VAR] if name not in normal]
    preset = hs.integers(1, 86_400_000) if presets is None else presets
    preset = preset | hs.sampled_from([*NAMED_TIMES])
    rungs: list[Doc] = []
    for index, kind in enumerate(kinds):
        block: Doc | None = None
        if kind in ("ctu", "ctd"):
            block = {"type": kind, "name": f"T{index}", "preset": draw(hs.integers(1, 5))}
            block["reset" if kind == "ctu" else "load"] = draw(logic)
        elif kind is not None:
            block = {"type": kind, "name": f"T{index}", "preset_ms": draw(preset)}
        outputs: list[Doc] = []
        if normal and draw(hs.booleans()):
            outputs.append({"type": "coil", "tag": normal.pop()})
        some: list[str] = []
        if latched:
            some = draw(hs.lists(hs.sampled_from(latched), unique=True, max_size=3))
        for name in some:
            outputs.append({"type": draw(hs.sampled_from(["set", "reset"])), "tag": name})
        if draw(hs.booleans()):
            target = draw(hs.sampled_from([*INT_VAR, "SPEED"]))
            outputs.append(
                {"type": "move", "value": draw(int16 | hs.sampled_from(ints)), "tag": target}
            )
        outputs = draw(hs.permutations(outputs))
        only_moves = bool(outputs) and all(o["type"] == "move" for o in outputs)
        if block is None and not outputs:
            outputs = [{"type": "move", "value": 1, "tag": "SPEED"}]
            only_moves = True
        free = block is None and only_moves and draw(hs.booleans())
        rungs.append(
            {
                "id": f"rung_{index}",
                "kind": "logic",
                "comment": draw(text),
                "logic": None if free else draw(logic),
                "block": block,
                "outputs": outputs,
            }
        )
    readable = [*INT_IN, *INT_VAR, *(f"{name}.CV" for name in counters)]
    for index, target in enumerate(MATHS_VAR[: draw(hs.integers(0, 3))]):
        rungs.append(
            {
                "id": f"maths_{index}",
                "kind": "st",
                "comment": draw(text),
                "st": f"{target} := {_maths(draw, [*readable, *MATHS_VAR[:index]])};",
            }
        )
    io = [
        *(point(tag, i, description=draw(text)) for i, tag in enumerate(BOOL_IN)),
        *(point(tag, i, type="INT") for i, tag in enumerate(INT_IN)),
        *(point(tag, i + 7, "output") for i, tag in enumerate(BOOL_OUT)),
        point("SPEED", 0, "output", "INT"),
        point("LEVEL_HMI", 1, "output", "INT", **{"class": "indicator"}),
    ]
    variables = [
        *(
            {"name": n, "type": "BOOL", "initial": draw(hs.none() | hs.booleans())}
            for n in BOOL_VAR
        ),
        *({"name": n, "type": "INT", "initial": draw(hs.none() | int16)} for n in INT_VAR),
        *({"name": n, "type": "INT", "description": draw(text)} for n in MATHS_VAR[:2]),
    ]
    return parse_ladder(
        {
            "version": 1,
            "name": "random_program",
            "io": io,
            "variables": variables,
            "times": [{"name": n, "value_ms": ms} for n, ms in NAMED_TIMES.items()],
            "rungs": draw(hs.permutations(rungs)),
        }
    )


@settings(max_examples=80, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(models())
def test_valid_models_compile_deterministically_with_a_sound_source_map(model: LadderModel) -> None:
    assert validate(model) == []
    compiled = compile_ladder(model)
    # The same document, read again, gives the same bytes.
    assert compile_ladder(parse_ladder(json.loads(model.model_dump_json()))) == compiled
    lines = compiled.source.splitlines()
    end = 0
    for item, span in zip(model.rungs, compiled.source_map, strict=True):
        assert span.rung == item.id
        assert end < span.start_line < span.end_line
        assert lines[span.start_line - 1].startswith(f"  (* {item.id}: ")
        assert lines[span.start_line - 2] == ""
        end = span.end_line
    # Text from the model never opens or closes a comment of its own.
    assert all(line.count("(*") == line.count("*)") <= 1 for line in lines)
    assert compiled.source.replace("\n", "").isprintable()


@settings(max_examples=30, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(models())
def test_valid_models_match_the_published_schema(model: LadderModel) -> None:
    validator = Draft202012Validator(json.loads(SCHEMA.read_text()))
    document = model.model_dump(mode="json")
    assert [e.message for e in validator.iter_errors(document)] == []  # pyright: ignore[reportUnknownMemberType]


@settings(max_examples=200, deadline=None)
@given(hs.data(), int16, int16)
def test_the_range_of_an_expression_holds_its_value(data: Any, first: int, second: int) -> None:
    [assignment] = st_block.parse(f"N := {_maths(data.draw, ['A', 'B'])};")
    low, high = st_block.value_range(assignment.value, {})
    value = st_block.evaluate(assignment.value, {"A": first, "B": second}.__getitem__)
    assert low <= value <= high
    # Written and read again, it is the same expression.
    assert st_block.parse(st_block.render_assignment(assignment)) == [assignment]


# --- On the pinned compiler ---


@pytest.fixture(scope="module")
def compiler() -> CompilerService:
    config = Settings()
    docker = shutil.which(config.docker_binary)
    if docker is None:
        pytest.fail("Docker is not on PATH; integration tests need it")
    service = CompilerService(
        DockerContainerRunner(docker),
        image=config.compiler_image,
        timeout_seconds=30,
        test_timeout_seconds=60,
    )
    service.warm_up()
    return service


GENERATE_ONLY = settings(
    max_examples=1,
    deadline=None,
    derandomize=True,
    database=None,
    phases=[Phase.generate],
    suppress_health_check=[HealthCheck.too_slow, HealthCheck.data_too_large],
)


@pytest.mark.integration
def test_random_models_always_compile(compiler: CompilerService) -> None:
    batch: list[LadderModel] = []

    @settings(GENERATE_ONLY, max_examples=60)
    @given(models(least=6))
    def collect(model: LadderModel) -> None:
        batch.append(model)

    collect()
    sources = [compile_ladder(model).source for model in batch]
    with ThreadPoolExecutor(4) as pool:
        for source, result in zip(sources, pool.map(compiler.compile, sources), strict=True):
            assert result.ok, f"{result.formatted}\n{source}"


def _literal(value: Value) -> str:
    return str(value).upper()


def _scenario(model: LadderModel, scans: list[dict[str, Value]], step_ms: int = 20) -> str:
    """An ST test that runs the scans and checks every value after each of them."""
    interpreter = LadderInterpreter(model)
    lines = ["TEST 'the compiled program follows the evaluation rules'"]
    lines += [f"VAR u : {model.name}; END_VAR"]
    for index, inputs in enumerate(scans):
        if index:
            lines.append(f"ADVANCE_TIME(T#{step_ms}ms);")
        lines += [f"u.{tag} := {_literal(value)};" for tag, value in inputs.items()]
        lines.append("u();")
        interpreter.scan(inputs, index * step_ms)
        for name, value in interpreter.values.items():
            if name in inputs or name in {time.name for time in model.times}:
                continue
            if name.endswith(".ET"):
                lines.append(f"ASSERT_TRUE(u.{name} = T#{value}ms);")
            elif isinstance(value, bool):
                lines.append(f"ASSERT_{_literal(value)}(u.{name});")
            else:
                lines.append(f"ASSERT_EQ(u.{name}, {value});")
    return "\n".join([*lines, "END_TEST", ""])


@pytest.mark.integration
def test_compiled_models_behave_as_the_rules_say(compiler: CompilerService) -> None:
    cases: list[tuple[str, str]] = []
    scan = hs.fixed_dictionaries(
        {
            **{tag: hs.booleans() for tag in BOOL_IN},
            **{tag: hs.sampled_from([-32768, -1, 0, 1, 500, 32767]) for tag in INT_IN},
        }
    )

    @settings(GENERATE_ONLY, max_examples=8)
    @given(
        models(hs.sampled_from([1, 20, 50, 60, 100]), least=6),
        hs.lists(scan, min_size=12, max_size=12),
    )
    def collect(model: LadderModel, scans: list[dict[str, Value]]) -> None:
        cases.append((compile_ladder(model).source, _scenario(model, scans)))

    collect()
    with ThreadPoolExecutor(4) as pool:
        reports = pool.map(compiler.run_tests, *zip(*cases, strict=True))
        for (source, tests), report in zip(cases, reports, strict=True):
            assert report.passed, f"{report.output}\n{source}\n{tests}"


@pytest.mark.integration
def test_timers_and_counters_behave_as_the_rules_say(compiler: CompilerService) -> None:
    """Every block with long and short presets, driven by inputs that change often and rarely."""
    presets = [1, 50, 100]
    blocks = [timer(kind, f"{kind.upper()}_{ms}", ms) for kind in BLOCK_KINDS[:3] for ms in presets]
    blocks += [
        {"type": "ctu", "name": "UP", "preset": 3, "reset": no("STOP_PB")},
        {"type": "ctd", "name": "DOWN", "preset": 2, "load": no("STOP_PB")},
    ]
    program = parse_ladder(
        {
            "version": 1,
            "name": "every_block",
            "io": [point("START_PB", 0), point("STOP_PB", 1), point("PUMP", 0, "output")],
            "variables": [],
            "rungs": [
                rung(no("START_PB"), block=block, id=f"r{i}") for i, block in enumerate(blocks)
            ],
        }
    )
    random = Random(6)
    tests: list[str] = []
    for likely in (0.1, 0.3, 0.7):
        start = False
        scans: list[dict[str, Value]] = []
        for _ in range(60):
            start = start != (random.random() < likely)
            scans.append({"START_PB": start, "STOP_PB": random.random() < 0.05})
        tests.append(_scenario(program, scans))
    source = compile_ladder(program).source
    with ThreadPoolExecutor(4) as pool:
        for report in pool.map(compiler.run_tests, [source] * len(tests), tests):
            assert report.passed, report.output


@pytest.mark.integration
def test_the_power_flow_vectors_hold_on_the_compiler(compiler: CompilerService) -> None:
    examples = SCHEMA.parent / "examples"
    cases: list[tuple[str, str]] = []
    for case in json.loads((examples / "ladder-vectors/power-flow.json").read_text())["cases"]:
        model = parse_ladder(json.loads((examples / "ladder" / case["ladder"]).read_text()))
        scans = [scan["inputs"] for scan in case["scans"]]
        cases.append((compile_ladder(model).source, _scenario(model, scans, case["step_ms"])))
    with ThreadPoolExecutor(2) as pool:
        for report in pool.map(compiler.run_tests, *zip(*cases, strict=True)):
            assert report.passed, report.output
