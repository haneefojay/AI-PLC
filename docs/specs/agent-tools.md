# agent.v1 — verification tools and evidence

The controller owns the stage and binds the confirmed spec, candidate, sandbox,
scenario and evidence. Tools receive only validated arguments. No external command,
file path, arbitrary code executor, verdict or rule override is accepted.
Descriptions and model output are untrusted data. Record suspicious instructions.
Never send keys, private logs or raw provider errors over the progress channel.

| Tool | Input | Result |
| --- | --- | --- |
| get_scenario | empty object | pinned I/O, scenario and fault descriptions |
| render_ladder (B6) | variables and rungs of a [`ladder.v1`](ladder-model.md) model, and an explanation (1 to 4000 characters) | the model with the confirmed I/O, its problems, or the compiled ST and its source map |
| compile_program | source (nonempty Structured Text, at most 64 KiB) | compile status and diagnostics |
| run_simulation | empty object | execute the entire pinned plan, return trace summaries |
| inject_fault | fault id from the plan | scheduled fault in its prescribed scenario |
| check_assertions | empty object | worker-evaluated failed checks and trace evidence |

For example, `{"name":"get_scenario","arguments":{}}` is valid.
Unknown tools, extra keys such as `disable_safety`, malformed arguments, unknown faults
and out-of-stage requests are rejected. Only worker checks determine success.

## Ladder output (added in B6, 2026-12-22)

The agent writes a ladder model, never ST ([ADR-0005](../adr/0005-ladder-model-as-generation-target.md)).
In the generate and repair stages the model has one tool, `render_ladder`.

- **The model writes only `variables`, `rungs` and `explanation`.** The server adds the version, the
  program name and the I/O map of the confirmed specification, so a program cannot use a wrong
  address or rename a tag. An `io` field in the arguments is refused like any other extra field.
- **The server compiles the ladder** to ST with the `ladder.v1` compiler. `compile_program` then
  compiles that ST with STruC++, as before. The round's program version has `source_kind: "ladder"` and
  `origin: "agent"`.
- **An invalid ladder is asked again** with its problems (code, message, rung, path) before anything is
  compiled. It is not a round: nothing ran, so there is no evidence to repair. A run may use at most
  **3** such extra calls in total. Each one is reserved against the budget like any other call and
  written to the run log. When they are used up, the run ends as `provider_error`.
- **Repair evidence** carries the previous `variables` and `rungs`, not only the ST. A compiler
  diagnostic names the rung it belongs to when the source map covers its line.
- **Limits.** One call may produce `AIPLC_AI_MAX_OUTPUT_TOKENS` (16,000; the conversation 8,000) and
  take `AIPLC_AI_TIMEOUT_SECONDS` (300). Current models always think first and the thinking counts as
  output, so the B5 limits (6,000 tokens, 60 s) were too low. The reservation covers the full output
  limit and the size of the prompt with the tool schema.
- **Choosing the tool.** Current Anthropic models refuse a forced tool call, so the prompt asks for the
  tool and the adapter checks the answer. OpenAI models are still forced. The rung schema is recursive,
  which neither provider's strict mode takes, so the validator is the check.
- An answer that was cut off, refused, or that does not hold exactly one complete tool call is
  unusable. It is never repaired by guessing; the run ends as `provider_error`.
- The live progress events name the tool as `render_ladder`.

## Run reads

GET under `/v1/runs/{run_id}` returns 200 for members in the active organisation.
An inaccessible run or manual run returns 404. The log requires the run creator
to remain a member (403 for other members).

- `/rounds` returns ordered attempts with round number, program_id, compile result,
  failed checks and selection. Retrieve source using runs.v1.
  `compile` is null until the round is judged, then `ok` and the `toolchain.v1` diagnostics. Each
  failed check has its scenario, id, rule text and up to three failure windows (typed, and `text`
  added, in F5; `text` is null for rounds stored before).
- `/explanation` returns explanation text for the selected attempt, or null while pending.
- `/agent-log` returns redacted model and tool activity, tokens and cost. Store metadata
  and prompt fingerprints in place of customer content in operational logs.
- `GET /v1/me/usage` adds ai monthly USD limit, used and remaining for the caller.
  Before each call, including retries, reserve the maximum charge against user and global
  monthly caps and check pause state. Settle actual usage once. Unknown charges remain reserved.

## Scripted model (development and CI only)

`AIPLC_AI_FAKE` replaces the provider with a deterministic one; production ignores it. It follows
the chosen plant and answers with that plant's reference ladder (B6). A description containing "first attempt fails" makes round 1 return a known-bad
program, so the repair loop, its diff and its evidence can be exercised (added in F5). Its calls
are reserved and charged at the configured prices (0 by default), so a budget stop goes through the
same guard as a real provider's.
