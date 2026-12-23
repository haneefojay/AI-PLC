# Benchmark

Measures what the verification loop adds: the same tasks, solved by the agent and by one plain answer of the
same model. Format, scoring and rules: [`docs/specs/benchmark.md`](../docs/specs/benchmark.md).

```
tasks/v1/<task>/   task.yaml, a passing and a failing ladder
tasks/v1/lock.json the hash of every task, and the date the set was frozen
results/raw/       raw exports (git-ignored); published summaries are committed in results/
```

```sh
uv run aiplc-benchmark tasks           # list the tasks and check their lock
uv run aiplc-benchmark tasks --lock    # lock changed tasks, while the set is not frozen
uv run aiplc-benchmark tasks --freeze  # lock them for good, before the first paid run
uv run aiplc-benchmark run --max-usd 40
make integration-tasks                 # every task's two programs on the real PLC runtime
```

- A frozen set never changes. A changed task goes into a new set (`tasks/v2/`), and results of two sets are
  never put together.
- The held-out scenario and the programs are never shown to a model. Do not copy anything from here into a
  prompt or an example; `packages/agent/tests/test_prompt_leaks.py` checks it.
- Results of the scripted model are never published.
