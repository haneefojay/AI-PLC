# Benchmark

Evaluation of the agent: the same tasks run with and without the verification loop, on each
configured model. Format and scoring: `docs/specs/benchmark.md` (planned, M6).

Metrics: first-attempt compile success, final pass rate after the loop (key comparison
against no loop), average rounds, time and cost per task, and fault-case pass rate.

Raw run output goes to `benchmark/results/raw/` (git-ignored); summarised results are
committed.
