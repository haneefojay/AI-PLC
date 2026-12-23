# aiplc-agent

Turns a confirmed io-spec.v1 snapshot into a draft ladder (`ladder.v1`), which the
server compiles to Structured Text ([ADR-0005](../../docs/adr/0005-ladder-model-as-generation-target.md)). The API and
worker share the module graph. Only the worker compiles a candidate, runs it against
the pinned bench or reference plant and judges the stored samples. The model
supplies variables, rungs and an explanation; the server adds the confirmed I/O map. Neither text nor tool arguments can set a verdict.

## Development

Run the normal setup and migrations, then start the API and the run worker with
`AIPLC_AI_FAKE=true` in both processes. In a verified session, send a tank description
and answer the clarification. Confirm the returned revision, then start an agent run
with that version and `tank-fill-drain`. The scripted adapter deliberately returns
the reference ladder so this checks orchestration rather than model quality.
For a conveyor or a batch mixer, omit the plant to exercise scripted level 1. Write
"first attempt fails" in the description to see a repair. The example inputs are
in [the schema examples](../../schemas/examples/io-spec/valid-start.json).

See [io-spec.v1](../../docs/specs/io-spec.md), [agent.v1](../../docs/specs/agent-tools.md)
and [runs.v1](../../docs/specs/runs.md). A pass applies only to the named checks and
verification level. Every program still requires engineer review.

On Docker VFS hosts that copy entire images at startup, set
`AIPLC_TEST_SANDBOX_START_SECONDS=300 AIPLC_COMPILE_TEST_TIMEOUT_SECONDS=240`
for the integration test command. This allows more time for test container startup.
The runtime scan interval and safety deadlines stay the same.

## Provider smoke

Keep keys in the server environment. Configure the provider, model and its matching
key, and explicitly set input and output prices, per-user monthly cap and global cap
as documented in `.env.example`. A distinct conversation model needs its own
input and output rates. Charges round up to the nearest millionth of a dollar. The first reservation seeds the database's global
limit. Subsequent settings changes do not overwrite it. The switch lives in
`usage_budget.paused`. Before each retry the guard checks it again and reserves
against both monthly ceilings. An uncertain charge stays reserved for the month.

With the pinned images, Postgres and Redis available, a deliberate local paid test
uses:

```sh
AIPLC_LIVE_AGENT_SMOKE=1 AIPLC_LIVE_AGENT_MAX_USD=<approved limit> uv run pytest -s -m integration \
  apps/api/tests/modules/runs/integration/test_live_agent.py
```

It spends real money: run it only with an approved spending limit. The limit is a hard budget for
the whole test, and the test refuses to start without it, the model's prices or its key. Use a
dedicated test database. It generates the motor, the tank and a four-step batch mixer from
confirmed fixtures with the configured provider, and writes the model, tokens, cost, rounds and
verdicts, without credentials, to `var/live-agent.json`. It is disabled in CI.

The adapter lets current models choose to call the tool (`tool_choice: auto`), because they
refuse a forced call, and accepts only one complete call. Their thinking counts as output, so
`AIPLC_AI_MAX_OUTPUT_TOKENS` must leave room for it. The benchmark
([`benchmark.v1`](../../docs/specs/benchmark.md)) compares the agent with its own first answer and
with one answer in plain Structured Text.
