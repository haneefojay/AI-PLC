# aiplc-agent

B5 turns a confirmed io-spec.v1 snapshot into draft Structured Text. The API and
worker share the module graph. Only the worker compiles a candidate, runs it against
the pinned bench or reference plant and judges the stored samples. The model
supplies source and explanation. Neither text nor tool arguments can set a verdict.

## Development

Run the normal setup and migrations, then start the API and the run worker with
`AIPLC_AI_FAKE=true` in both processes. In a verified session, send a tank description
and answer the clarification. Confirm the returned revision, then start an agent run
with that version and `tank-fill-drain`. The scripted adapter deliberately returns
the reference program so this checks orchestration rather than model quality.
For a conveyor, omit the plant to exercise scripted level 1. The example inputs are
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
uses `AIPLC_LIVE_AGENT_SMOKE=1 uv run pytest -m integration -k live_tank apps/api/tests/modules/runs/integration/test_agent.py`.
Use a dedicated test database. This test uses the confirmed tank fixture and the
configured real provider for program generation. It is disabled in CI. Record the
provider, model, result, rounds and cost without credentials. Benchmark mode
`AIPLC_AI_BASELINE=true` makes one attempt with the same verification checks.
