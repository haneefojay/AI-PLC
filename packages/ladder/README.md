# aiplc-ladder

The ladder model of [`ladder.v1`](../../docs/specs/ladder-model.md): its classes, its validation and
the deterministic compiler to Structured Text. It imports no application code (ADR-0017).

| Module | What it holds |
| --- | --- |
| `models.py` | The model. The published schema and the API use the same shape |
| `validator.py` | Size and depth, then shape, then meaning. Every problem has a code, a rung and a path |
| `st_block.py` | The ST block language: a tokenizer, a parser and the range analysis that refuses overflow |
| `compiler.py` | Model to ST with a source map. A model with problems is never compiled |
| `reserved.py` | Names that the pinned compiler or its native build cannot use |
| `building.py`, `testing.py` | Short builders and a ladder interpreter, for tests and scripted programs |

```python
from aiplc_ladder import compile_ladder, parse_ladder

compiled = compile_ladder(parse_ladder(document))  # raises LadderInvalidError with its problems
compiled.source, compiled.source_map
```

**Tests.** `uv run pytest packages/ladder` checks the exact ST of every element, every problem code and
random valid models. With `-m integration` (needs `make compiler-image` and `make plc-up`) the random
models are compiled by the pinned compiler and compared with the interpreter scan by scan, and the
reference ladders run on the real runtime. After a deliberate change to the evaluation rules, run
`uv run python packages/ladder/tests/regen_vectors.py`.
