# agent.v1 — verification tools and evidence

The controller owns the stage and binds the confirmed spec, candidate, sandbox,
scenario and evidence. Tools receive only validated arguments. No external command,
file path, arbitrary code executor, verdict or rule override is accepted.
Descriptions and model output are untrusted data. Record suspicious instructions.
Never send keys, private logs or raw provider errors over the progress channel.

| Tool | Input | Result |
| --- | --- | --- |
| get_scenario | empty object | pinned I/O, scenario and fault descriptions |
| compile_program | source (nonempty Structured Text, at most 64 KiB) | compile status and diagnostics |
| run_simulation | empty object | execute the entire pinned plan, return trace summaries |
| inject_fault | fault id from the plan | scheduled fault in its prescribed scenario |
| check_assertions | empty object | worker-evaluated failed checks and trace evidence |

For example, `{"name":"get_scenario","arguments":{}}` is valid.
Unknown tools, extra keys such as `disable_safety`, malformed arguments, unknown faults
and out-of-stage requests are rejected. Only worker checks determine success.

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
the chosen plant. A description containing "first attempt fails" makes round 1 return a known-bad
program, so the repair loop, its diff and its evidence can be exercised (added in F5). Its calls
are reserved and charged at the configured prices (0 by default), so a budget stop goes through the
same guard as a real provider's.
