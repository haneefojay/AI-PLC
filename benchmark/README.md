# Verification loop benchmark

Measure how often the same ladder passes a held-out scenario before and after verification.
The [protocol](../docs/specs/benchmark.md#9-evaluation-protocol-b11) defines the four stages,
paired comparisons, exclusions and uncertainty estimates.

## Check the tasks

```sh
uv run aiplc-benchmark --task-set v1 tasks
uv run aiplc-benchmark tasks
uv run pytest -q packages/core/tests/modules/evaluation packages/agent/tests/test_prompt_leaks.py
make integration-tasks
```

The default set, v2, locks the original ten tasks in `tasks/v1/` by reference and adds
fourteen in `tasks/v2/`. The 24 tasks cover 12 reference tasks (four tasks each for motor,
tank and short wastewater), six fixed compositions and six specification-only benches.
Each folder has the requirements, scenarios, assertions and two ladder fixtures. Keep all
held-out scenarios and both fixtures out of prompts and examples.

Use `tasks --lock` to refresh a draft after review. Before a paid run, review the exact
hashes and runtime checks, then use `tasks --freeze` and commit the lock. Frozen sets and
their dependencies never change. Use a new set for revisions. For a historical run, put
`--task-set v1` before the command, including when resuming or exporting.

## Rehearse without a provider

Use a migrated development database, Redis, the compiler and sandbox images and a
`make run-worker` process. Set `AIPLC_AI_FAKE=true` for both the command and the worker.
The [scripted configuration](sweep.scripted.json) has placeholder names and prices.
In scripted mode the runner substitutes two named fixtures and zero prices. It refuses
to start this file in live mode. The example ceiling is only for this rehearsal.

```sh
uv run aiplc-benchmark sweep benchmark/sweep.scripted.json --max-usd 1 --repeats 3 --seed 1
uv run aiplc-benchmark list
```

The command prints the sweep ID (also the first benchmark ID) and each benchmark ID as
it starts. The full rehearsal schedules 144 task repeats and can take hours. The worker
gives member runs priority. Use the printed IDs in these commands as needed.

```sh
uv run aiplc-benchmark resume-sweep "$SWEEP_ID"
uv run aiplc-benchmark show "$FIRST_ID"
uv run aiplc-benchmark report "$FIRST_ID" "$SECOND_ID" --out var/benchmark
```

Resume skips finished work, preserves the first answers and keeps the original joint
spending limit. It checks the pinned settings and replays a stored program when available
to detect toolchain drift. An interrupted sweep can resume after the cause is fixed.
A depleted lifetime budget cannot be raised by resuming either configuration.

## Rebuild and review

`report` reads stored measurements. It writes `benchmark-results.md`, two SVG figures,
a JSON summary and a CSV per configuration, and `comparison.json`. The difference is
second minus first, restricted to scored task/repeat pairs in common. Rebuild into a
second directory and compare the files with `diff -r`. The three ladder stages in the
CSV share one agent run. Count its cost once. Use the summary for total spend including
dropped attempts. Previews belong in ignored `var/` or `benchmark/results/raw/` only.

## Paid work is deferred

The team must approve the budget and the live checks before any provider sweep. Use a
private copy of the configuration with `scripted` set to false, exact model IDs and current
positive USD prices per million input and output tokens. Store both provider keys only
in the environment. Keep fake mode off on both processes. The frozen set, both keys,
the shared ceiling and monthly headroom are checked before spending. Allow enough for
at least three repeats per task and model, retries and the maximum cost of a final repeat.

Review the real results and exclusions before generating the chapter in `docs/evaluation/`
or using `publish` for either benchmark. The signed-in comparison endpoint takes **published
summary IDs**, distinct from the run IDs above. Only reviewed provider results can inform
the default model decision under [ADR-0012](../docs/adr/0012-ai-provider-chosen-by-benchmark.md).
