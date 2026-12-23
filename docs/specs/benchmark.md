# benchmark.v1: tasks, stages, scoring and reports

Status: Accepted (B7, 2026-12-23). Schema: [`schemas/benchmark-task.schema.json`](../../schemas/benchmark-task.schema.json).
API: `GET /v1/benchmark/summaries` in [`apps/api/openapi.json`](../../apps/api/openapi.json).
Decisions: [B7 in the backend roadmap](../roadmaps/backend-roadmap.md).

The benchmark answers one question: **how much does the verification loop add** to what a model writes by
itself? Ten fixed tasks are given to the agent and to a plain baseline, with the same model and settings, and
every program is judged by the product's own compiler, PLC runtime, simulator and checks.

## 1. Tasks

A task set is a folder `benchmark/tasks/<set>/`. Each task is a folder with `task.yaml`, a program that passes
and a program that fails.

| Field | Meaning |
| --- | --- |
| `plant` | The reference plant whose I/O map, interlocks, components and timing the task uses. They are read from the plant's own file, so tags and addresses are written once |
| `components` | Components to add to the plant, or to replace by id, for example a collecting tank |
| `title`, `level` | A short name, and 1 (simple) to 3 (hard) |
| `description` | The requirements, one per entry (at most 400 characters). They are numbered from 1 |
| `checks` | Assertions (`A1`, `A2`, …) in the plant's assertion language, each with `from`: the requirements and I/O points it follows from |
| `visible` | The scenarios and faults the agent works with |
| `held_out` | One scenario with its faults that the model never sees |
| `programs` | The passing ladder, and the failing ladder with the scenario and check it must fail |

Rules, checked by the loader or by tests:

1. **Nothing hidden is required.** Every check names the requirement or I/O fact it follows from. Numbers a
   check needs (a time, a level, a tolerance) are in that requirement. The fixed safety rules
   ([`safety-rules.md`](safety-rules.md)) always apply too; both prompts state them.
2. **The held-out scenario has no check of its own.** It runs the same checks under other conditions. Every
   check must also apply in at least one visible scenario.
3. **A scenario's description says how it starts** when it does not start from the plant's normal state,
   because the specification sent to the model has no field for it.
4. **The passing ladder passes** every visible scenario and the held-out one, on the soft PLC with one to
   three steps of delay and on the real runtime.
5. **The failing ladder fails for the reason the task names**: exactly the named check, in the named scenario.
6. **Tasks stay out of the prompts.** No text and no program of a task appears in a prompt or example, and no
   statement or rung with other tag names either.

### Held-out separation

A task is built into **two plant documents** with their own hashes: the visible one, with the task's id, and the held-out
one, with `-held-out` added. The visible document, the specification and every request to the model are built from the
visible part only. A check that is limited to some scenarios names only the visible ones there. The result of a held-out run is
written to the benchmark's own tables and is never part of a repair request.

### Versions

`lock.json` in the task set holds a hash of each task as it is built (both documents and the description) and
one hash of the set. **A changed task needs a new set** (`v2`): CI fails when a task and its lock differ, and the
tool that writes the lock refuses to change a frozen set. A change to a reference plant that a task uses counts
as a change of the task. Every result stores the set and its hash. Results of different sets are never mixed.

## 2. What the model is given

One fixed mapping from a task to a request, used for the agent and for the plain baseline:

| Request field | From the task |
| --- | --- |
| `spec.io`, `spec.interlocks` | The plant's I/O map and interlocks |
| `spec.steps` | `description`, in order |
| `spec.scenarios` | The visible scenarios: id, description, duration, faults, operator actions |
| `spec.assertions` | The checks: id, text, expression, visible scenarios |
| `spec.timers`, `assumptions`, `open_questions` | Empty |
| `plant` | The task's id |
| `scenarios` | The visible scenarios' ids, descriptions, faults and durations |
| `feedback` | Empty in the first request |

`from`, the level, the components, the held-out scenario and the programs are never sent. The first request of the agent
and the baseline's request hold the same bytes; only the system prompt and the tool differ
([`agent.v1`](agent-tools.md)).

## 3. Stages

One agent run gives three results, and one more call gives the baseline.

| Stage | Program |
| --- | --- |
| `first_answer` | The agent's first ladder as the model wrote it. A ladder that the validator refuses is a failure |
| `validated` | The program of round 1, after at most three corrections of a refused ladder |
| `repaired` | The program the agent run ends with, after repairs from simulation feedback |
| `structured_text` | One answer in plain Structured Text, with no correction |

- Each stage's program is judged on the visible scenarios and on the held-out one.
- Stages with the same program share its results. It is judged once.
- The baseline and the agent get the same model, output limit, call timeout and requirements.

## 4. Scoring

- **Pass, visible:** every check and safety rule passes in every visible scenario.
- **Pass, held out:** every check and safety rule passes in the held-out scenario.
- **The headline is the held-out pass rate.** The agent keeps its best attempt on the visible checks, so its visible
  rate cannot fall from one stage to the next and would flatter it. Both rates are always shown, never merged.
- **Every percentage carries its counts**: tasks and repeats. With one repeat a result is labelled descriptive only.
- **Gained and lost:** for each pair of stages, the tasks that fail in one and pass in the other, in both directions.

A failed stage has one reason, the first that applies:

| Reason | Meaning |
| --- | --- |
| `refused_format` | No program: the ladder was invalid, or the answer was cut off, refused by the model or not one complete tool call |
| `compile_error` | The program does not compile, or the PLC runtime cannot build it ([`runs.v1`](runs.md) §3) |
| `safety_rule` | At least one fixed safety rule failed (`SR-…`) |
| `failed_check` | At least one of the task's checks failed |

Also reported: programs that compile at the first attempt, fault scenarios passed, rounds, calls, time, tokens and cost.

## 5. What is not the model's failure

- **The provider** is asked again up to twice when it fails or times out. The time limit here is that of one call.
- **The sandbox** is tried again up to twice with the same program ([`runs.v1`](runs.md) §11).
- **A program that the PLC runtime cannot build is the model's failure**, not a sandbox fault: it is a `compile_error`.
- **The first answer is never drawn again.** If a fault stays after the retries, or the worker is lost, that repeat of the
  task is dropped from every stage and from the baseline, and the drop is counted and named with its cause.
- A repeat whose model never answered has nothing to protect. It is left open and done when the run is resumed.
- **The run's time limit:** the best round that was completed is scored, and the result says that the limit was reached.
  With no completed round the repeat is dropped.

## 6. Running it

```sh
uv run aiplc-benchmark tasks                       # list the set and check its lock
uv run aiplc-benchmark run --max-usd 10            # start; needs the run worker, a key and the prices
uv run aiplc-benchmark resume <id> [--max-usd 15]  # go on at the first open repeat
uv run aiplc-benchmark export <id> --out var/      # JSON and CSV
uv run aiplc-benchmark publish <id>                # make the summary visible in the product
```

- **Spending.** `--max-usd` is required for a paid model. The budget guard enforces it together with the monthly
  limits, before every call, for the agent and the baseline. The tool refuses to start without prices and a key, or
  when the monthly limits do not leave room for it. A repeat starts only when the most it could cost still fits,
  with every call asked once; the limit should therefore be the expected cost plus the worst case of one repeat. Calls
  that time out stay charged in full, so many of them near the limit can still end a repeat, which is then dropped with
  the cause `budget_exhausted`. An agent run keeps the limit it started with: a resume with a lower limit is refused
  until that run has ended.
- **Costs.** The agent's and the baseline's cost both hold every charge of their calls, unknown ones in full. The total
  also covers dropped repeats and calls without an answer, so it can be more than the sum of the two.
- **One benchmark at a time**, and a run is submitted only when no member's run is queued or running.
- **An interrupted run goes on where it stopped.** Answers and runs that exist are used, not made again.
- **Pinned at the start:** the task set and its hash, provider, model, prices, prompt versions, limits, repeats and seed.
  The compiler, simulator version and images are read from each scored run, also from one that did not compile or
  reached its time limit, and a benchmark cannot go on with others. It stops; after going back to the first
  versions it can be resumed. Before a resumed benchmark asks a model again it runs one stored program to compare the
  versions, so no answer is paid for with the wrong ones. A judging run made with the others is done again. An agent run made with them is dropped
  (`versions_changed`), because its repairs were steered by them.
- The benchmark has its own user, organisation and project. Nothing of a member is read or shown.

## 7. Publishing

`publish` writes an immutable summary. It refuses a run that is not finished, that used the scripted model, whose task set is not
the frozen one, or that mixes versions. The exported JSON has the same shape as the published summary, with a label that says when it
is not publishable.

`benchmark.v1`, for signed-in users, read only:

- `GET /v1/benchmark/summaries`: the published summaries, newest first, with the headline of each stage. The list is empty until a
  paid run has been published.
- `GET /v1/benchmark/summaries/{summary_id}`: one summary with its settings, all stages, gained and lost tasks, dropped repeats and
  the result of each task. 404 when there is none.

A summary holds no user, organisation, key, prompt text or program.

## 8. Limits of what it says

- Ten tasks on three simulated plants are a small sample. A difference of one task is ten points.
- One held-out scenario per task shows that a program is not fitted to the visible scenarios. It is not a proof.
- The three agent stages come from the same run, so they are paired. The baseline is a separate draw.
- Times are scaled down for simulation. Nothing here says that a program is ready for a real plant.
