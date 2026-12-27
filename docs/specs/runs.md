# `runs.v1`: program versions, verification runs and reports

- **Version:** 1 · **Status:** Accepted (2026-12-18; §1a program drafts added in F4; ladder programs added in B6; §10a and §11 added in B7; §12 added in B9) · **Phase:** B4 · **Consumed by:** web (F4),
  agent (B5, through `RunService`)
- **Related:** [`run-events.v1`](run-events.md) (live progress) · [`trace.v1`](trace-format.md) ·
  [`plants.v1`](plants.md) · [`safety-rules.md`](safety-rules.md) · [`projects.v1`](projects.md) ·
  [API conventions](api-conventions.md) · [ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md)
- **Source of truth for shapes:** `apps/api/openapi.json` (tags `programs`, `runs`, `usage`).

A **program version** is an immutable snapshot of Structured Text saved in a project. A **run**
verifies one program version against one reference plant: it compiles the program, runs it in a
sandbox against every scenario and fault case of the plant, and judges every plant assertion
and every fixed safety rule on the recorded traces. The **report** is built only from the
results stored at the end of the run, never from the live stream.

Every endpoint needs a session and works in the session's **active organisation**: programs and
runs of another organisation (including the user's other organisations that are not active)
answer `404 not_found`. Every member of the organisation can save programs, start, read and
cancel runs ([`organizations.v1`](organizations.md) §2, `work_on_projects`).

## 1. Program versions

| Method and path | Body or query | Success | Errors |
| --- | --- | --- | --- |
| `POST /v1/projects/{project_id}/programs` | ST: `source` (1 byte to 64 KiB of UTF-8). Ladder: `source_kind: "ladder"` and `ladder` (a [`ladder.v1`](ladder-model.md) model). Both: `label` (optional, ≤ 120 characters) | `201 ProgramVersion`, or `200` with the latest version when it already holds the same program | 404, `409 conflict` (archived project), `413 payload_too_large`, 422 |
| `GET /v1/projects/{project_id}/programs` | `?limit`, `?cursor` | `200 {"items": [ProgramVersionSummary], "next_cursor"}`, newest first | 404 |
| `GET /v1/programs/{program_id}` | none | `200 ProgramVersion` | 404 |
| `GET /v1/programs/{program_id}/ladder` | none | `200 ProgramLadder` ([`ladder.v1`](ladder-model.md) §5) | 404 |

`ProgramVersion`: `id`, `project_id`, `organization_id`, `version` (1, 2, 3 … per project),
`label` (string or null), `origin` (who wrote it: `manual` or `agent`), `source_kind` (what it was
written in: `st` or `ladder`, added in B6), `scripted` (§10b), `sha256` (lowercase hex of the source as UTF-8), `size_bytes`, `source`, `created_by_user_id`,
`created_at`. `ProgramVersionSummary` is the same without `source`.

**Rules.** Versions are immutable: no endpoint edits or deletes one, and the database rejects
updates. The source is stored exactly as sent (no trimming, no newline changes) so its hash is
the hash the report shows. Saving the same source as the project's latest version returns that
version instead of creating a duplicate (a double-clicked Save).

**Ladder programs (added in B6, 2026-12-22).** `source_kind` and `origin` are separate: an engineer and
the agent can each write either kind. A ladder version stores the model, the ST that the server
compiled from it and the source map, so every run, hash and export still works on the ST. The client
never sends the ST of a ladder program. A model with problems is refused (`422`, `details` holds the
`ladder.v1` problems) and nothing is saved. A body without `source_kind` is an ST program, as before
B6. Saving the ST of a ladder program after editing it creates an ST version **without** a ladder,
because the old ladder no longer describes it. For a double-clicked Save, an ST program equals the
latest version when the `sha256` is the same; a ladder program equals it only when the latest
version is a ladder with the same model.

## 1a. Program drafts (added in F4, 2026-12-18)

A **draft** is the program an engineer is still editing in a project's workspace: one per user per
project, kept on the server so it survives a closed tab, another device or a crash. It is **not**
a program version. A draft is never compiled by a run, verified, approved, deployed or exported;
only a saved version is. Pressing Run in the web app saves the draft as a version first (§1), and
the run verifies that version.

| Method and path | Body or query | Success | Errors |
| --- | --- | --- | --- |
| `GET /v1/projects/{project_id}/program-draft` | none | `200 {"draft": ProgramDraft \| null}` | 404 |
| `PUT /v1/projects/{project_id}/program-draft` | `source` (0 bytes to 64 KiB of UTF-8), `base_program_id` (a version of this project, or null), `revision` (the revision the client last saw; `0` when it has none) | `200 ProgramDraft` | 404, `409 conflict` (stale revision, or archived project), `413 payload_too_large`, 422, `429 rate_limited` |
| `DELETE /v1/projects/{project_id}/program-draft` | `?revision=` (required) | `204` (also when there is no draft) | 404, `409 conflict` (stale revision, or archived project), 422 |

`ProgramDraft`: `project_id`, `source`, `sha256` (as for versions), `size_bytes`,
`base_program_id` (the version the draft started from, or null), `revision` (1, 2, 3 …),
`updated_at`.

**Rules.**

- **Private to its user.** The draft is the caller's own: the routes take no user id, and no
  endpoint returns another member's draft. Tenancy is the project's: a project of another
  organisation, or of an organisation that is not active, answers `404 not_found`.
- **Revisions, never a silent overwrite.** A `PUT` or `DELETE` succeeds only when `revision`
  equals the stored draft's revision (or is `0` when there is none), and a successful `PUT` stores
  `revision + 1`. Otherwise it answers `409 conflict` with the stored draft in `details`
  (`[{"current": ProgramDraft}]`; `[{"current": null}]` when the draft was discarded), so the client
  can show both copies and let the engineer choose. The check and the write are one statement, so
  two tabs or devices cannot both win.
- **Same limits as versions.** 64 KiB of UTF-8; the source is stored exactly as sent. An empty
  source is allowed (a cleared editor). `base_program_id` that is not a version of this project is
  `422 validation_error`. An archived project's draft can be read but not changed (`409`).
- **Rate.** At most 120 writes (`PUT` and `DELETE`) per user per minute, enough for saving about
  one second after typing stops; over it, `429 rate_limited` with `Retry-After`.
- **Deletion.** A draft is deleted with its project and with its user's account (database
  cascades), and when its user stops being a member of the project's organisation (they left or
  were removed). No audit event is written per draft write: drafts are work in progress.
- **Platform staff never read drafts.** A draft is program content
  ([ADR-0018](../adr/0018-platform-administration.md) "metadata, never content"); no admin route
  returns or counts its source.

## 2. Runs

| Method and path | Body or query | Success | Errors |
| --- | --- | --- | --- |
| `POST /v1/runs` | `program_id`, `plant_id`, `mode` (`manual`), `seed` (optional, 0–2147483647, default 0). Header `Idempotency-Key` (optional, §4) | `202 Run` (status `queued`) | `403 email_not_verified`, 404 (program or plant), `409 conflict` (archived project; idempotency key reused with another body), 422, `429 rate_limited` (§5) |
| `GET /v1/runs/{run_id}` | none | `200 Run` | 404 |
| `GET /v1/projects/{project_id}/runs` | `?limit`, `?cursor`, `?program_id` (optional filter) | `200 {"items": [Run], "next_cursor"}`, newest first | 404 |
| `POST /v1/runs/{run_id}/cancel` | none | `202 Run` | 404, `409 conflict` (the run has finished) |
| `GET /v1/runs/{run_id}/report` | none | `200 RunReport` | 404, `409 conflict` (not finished yet) |
| `GET /v1/runs/{run_id}/trace` | `?scenario=` (required) | `200` `trace.v1` document | 404 (run, or no stored trace for that scenario), 422 |
| `GET /v1/runs/{run_id}/internal-values` | `?scenario=` (required) | `200` [`internal-values.v1`](internal-values.md) record, for display only | 404 (run, or nothing recorded for that scenario), 422 |
| `WS /v1/runs/{run_id}/events` | `?after_seq=` | live events, [`run-events.v1`](run-events.md) | see that spec |

`Run`:

| Field | Meaning |
| --- | --- |
| `id`, `organization_id`, `project_id`, `program_id` | Identity and scope. |
| `program_sha256` | The hash of the program version that is verified. |
| `plant_id`, `plant_version` | The plant and its version hash at creation (pinned: a later plant edit does not change this run). |
| `mode` | `manual` (B4); `agent` arrives with B5. |
| `status` | §3. |
| `failure_category` | Null unless the run ended other than `passed` (§3). |
| `seed`, `time_limit_seconds` | The seed of the plant's random generator; the run's wall-clock limit. |
| `lane` | `standard`, or `long` for a plant with real process times (§12, added in B9). |
| `queue_position` | While `queued`: how many queued runs of the same lane are ahead of it plus one; otherwise null. |
| `scenarios_total`, `scenarios_done`, `current_scenario` | Progress: every required scenario and fault case of the plant, how many have finished, and the one running (or null). |
| `estimated_seconds_left` | About how long a running manual run still needs, from the planned scenario times (added in B9). Null while it waits, for an agent run, whose number of rounds is not known, and once it has finished. |
| `cancel_requested_at` | Set when a cancel was asked for a running run; null otherwise. |
| `last_event_seq` | The highest `seq` stored for the run's events (0 before the first). |
| `created_by_user_id`, `created_at`, `started_at`, `finished_at` | `started_at` is when a worker claimed the run. |

## 3. Lifecycle

```text
queued ─► compiling ─► simulating ─► evaluating ─► passed | failed
   │          │            │                       │
   │          ├────────────┴─► failed (compile_error)
   │          │            │                       │
   └──────────┴────────────┴───────────────────────┴──► cancelled | timed_out | error
```

| Status | Meaning |
| --- | --- |
| `queued` | Stored and waiting for a run worker. |
| `compiling` | Claimed by a worker; the program is compiling. |
| `simulating` | The sandbox is running scenarios. |
| `evaluating` | Every scenario has a trace; results are being judged and stored. |
| `passed` | **Every** plant assertion and safety rule passed in **every** required scenario and fault case. |
| `failed` | The program did not compile or could not be built for the PLC, or at least one assertion or safety rule failed. |
| `cancelled` | A member cancelled it. |
| `timed_out` | It reached its time limit. |
| `error` | The product could not finish the verification (sandbox, runtime, worker or trace problem). Nothing is concluded about the program. |

**Allowed transitions** are exactly the arrows above: `compiling → failed` and
`simulating → failed` only with `compile_error`, and `evaluating → failed` only with `assertions_failed`. A queued run can end
`cancelled` (a member), `timed_out` or `error` (maintenance) without ever being claimed. A
terminal status never changes. A run ending `passed`, or `failed` / `assertions_failed`, must
have every planned scenario and its trace stored; `passed` needs every scenario passed and
`failed` at least one failed. A `long` run ends at its first failed scenario instead (§12). The service enforces this and a database trigger rejects any
other transition, and any update of a finished run except archival fields.

**No false pass.** Only the evaluator's stored results can produce `passed`. Cancel, timeout, a
worker crash, a lost worker, a sandbox failure or an invalid trace end the run `cancelled`,
`timed_out` or `error`, never `passed` and never `failed`.

`failure_category`:

| Status | Categories |
| --- | --- |
| `failed` | `compile_error`, `assertions_failed` |
| `cancelled` | `cancelled` |
| `timed_out` | `time_limit` |
| `error` | `sandbox_error`, `runtime_error`, `plant_not_polled`, `trace_invalid`, `worker_lost`, `worker_shutdown`, `internal`; agent runs also `provider_error`, `ai_paused`, `budget_exhausted` and `no_usable_program` (§10a) |

**A program that compiles and cannot run** (added in B7). The compiler accepts some programs that the PLC runtime
cannot take: one without `CONFIGURATION Config0`, or one whose generated code does not build, for example with a
named constant as a `CASE` label. The program is at fault, so the run ends `failed` / `compile_error`, `compile.ok` is
false and a diagnostic says why. It has no line, because the runtime reports a place in generated code. A build
that failed for another reason (time, memory, disk) stays `error` / `runtime_error`.

**Compile timeout.** A compile that passes the compiler's own limit
([toolchain.v1 §4](toolchain.md#4-limits)) ends the run `error` / `internal`, and the message says
that the compiler did not finish in time and that nothing is concluded about the program.

**Time limit.** Computed at creation from the plant (compile and sandbox start-up budgets, plus
each scenario's duration and an upload budget per scenario) and capped by
`AIPLC_RUN_TIME_LIMIT_MAX_SECONDS`.

**Cancel.** A queued run becomes `cancelled` at once. A running run records
`cancel_requested_at`; its worker stops the sandbox at the next step and ends it `cancelled`.
Cancelling a run that already asked to cancel returns it unchanged.

## 4. Idempotency

`POST /v1/runs` accepts `Idempotency-Key` (8 to 128 characters from `A-Z a-z 0-9 . _ : -`;
anything else is `422`). The same key from the same user within 24 hours returns the original
status and body without creating a run, even when the two requests arrive together. The same
key with a different body returns `409 conflict`. Keys are scoped per user and per endpoint.

## 5. Quotas

Limits are read when a run is created, from the `usage` module: a default from settings,
overridden per organisation, then per user (platform staff change overrides from B13).

| Limit | Default | Setting |
| --- | --- | --- |
| Runs at the same time per user (queued or running) | 1 | `AIPLC_RUNS_CONCURRENT_LIMIT` |
| Long runs (§12) at the same time per user, counted apart | 1 | `AIPLC_LONG_RUNS_CONCURRENT_LIMIT` |
| Runs started per user per UTC day, both lanes | 50 | `AIPLC_RUNS_DAILY_LIMIT` |

Exceeding one answers `429 rate_limited` with `Retry-After` (seconds; for the concurrent limit, a
short polling hint) and one `details` entry: `{"quota": "concurrent_runs" | "concurrent_long_runs" | "daily_runs",
"limit": n, "used": n, "resets_at": "…Z" | null}`. A run that is refused is not counted.
Global concurrency is the number of run workers (ADR-0016).

`GET /v1/me/usage` → `200`:

```json
{
  "runs": {
    "day": "2026-12-18",
    "used_today": 3,
    "daily_limit": 50,
    "remaining_today": 47,
    "active": 1,
    "concurrent_limit": 1,
    "long_active": 0,
    "long_concurrent_limit": 1,
    "resets_at": "2026-12-19T00:00:00Z"
  },
  "ai": { "used_usd": 0.42, "limit_usd": 10, "remaining_usd": 9.58 }
}
```

`ai` is the caller's AI budget for the month. A model call is refused with `budget_exhausted` when its
largest possible cost would pass the caller's or the global limit, so that can happen before
`remaining_usd` reaches 0.

## 6. The report

`GET /v1/runs/{run_id}/report` (finished runs only):

```json
{
  "run_id": "…",
  "status": "failed",
  "failure_category": "assertions_failed",
  "verification_level": "reference_plant",
  "draft_label": "Draft — requires engineer review",
  "scripted": false,
  "program": { "id": "…", "version": 3, "sha256": "9f2c…", "scripted": false },
  "plant": { "id": "tank-fill-drain", "name": "Tank fill and drain", "version": "sha256:3f…" },
  "summary": {
    "scenarios_total": 4, "scenarios_passed": 3, "scenarios_not_run": 0,
    "assertions_checked": 41, "assertions_failed": 1
  },
  "compile": { "ok": true, "diagnostics": [] },
  "scenarios": [
    {
      "id": "stuck-high-switch",
      "description": "…",
      "initial": { "inputs": {}, "levels_l": {} },
      "faults": ["stuck-high-switch"],
      "duration_ms": 20000,
      "outcome": "failed",
      "trace_sha256": "…",
      "assertions": [
        {
          "id": "A2", "fixed": false, "text": "The tank never overflows.",
          "expression": "never(T1.overflow)", "status": "failed", "checks": 1,
          "failures": [{ "start_ms": 14250, "end_ms": 20000, "message": "…" }]
        }
      ]
    }
  ],
  "provenance": {
    "program_sha256": "9f2c…",
    "plant_version": "sha256:3f…",
    "compiler": { "name": "strucpp", "version": "1.0.0" },
    "runtime": { "version": "v4.4.1", "image": "ghcr.io/autonomy-logic/openplc-runtime:v4.4.1@sha256:…" },
    "simulator_version": "0.3.0",
    "sandbox_image": "aiplc/sandbox:…@sha256:…",
    "worker_version": "0.1.0",
    "seed": 0,
    "timing": { "step_ms": 50, "scan_ms": 20, "poll_ms": 20, "estop_budget_ms": 150 }
  },
  "error": null,
  "created_at": "…Z", "started_at": "…Z", "finished_at": "…Z"
}
```

| Field | Meaning |
| --- | --- |
| `verification_level` | `reference_plant`: the plant is a hand-built reference plant with a golden program that passes and known-bad programs that fail. `specification` uses a scripted bench. `composed_plant` uses an immutable user-confirmed model. Its `verification_limit` discloses that a shared misunderstanding in model and program can pass ([ADR-0008](../adr/0008-verification-levels-for-general-processes.md)). |
| `draft_label` | Always present, always this text. A program is a draft until an engineer approves it (B9). |
| `scripted` | Whether the scripted model stood in for a real one in this run; `program.scripted` says the same of the program (§10b). A manual run of a program that the scripted model wrote is `false` and its program `true`. |
| `compile` | `ok` and the compiler diagnostics (the shape of `toolchain.v1`). A program that does not compile ends `failed` / `compile_error` with no scenarios run. |
| `scenarios[]` | Every required scenario and fault case of the plant, in plant order (in a `long` run: shortest first). `initial` is where the scenario starts when that is not the plant's rest state (`inputs` by tag, `levels_l` by tank; both empty for runs created before B7). `outcome` is `passed`, `failed` or `not_run` (when the run ended before it). `assertions` lists the plant assertions that apply to the scenario, then the fixed safety rules, exactly as in `trace.v1`; safety rules are never filtered out. |
| `provenance` | Written at creation (program, plant, seed) and completed by the worker (compiler, runtime, simulator, sandbox image, worker, timing). No endpoint edits it. `trace_sha256` per scenario is the SHA-256 of the stored trace's canonical JSON. |
| `error` | For `error`, `timed_out` and `cancelled`: `{"message": "…"}`, safe to show (no internals). Null otherwise. |

The report is plain data that reads as text: every assertion carries its plain-language rule.

## 7. Traces

`GET /v1/runs/{run_id}/trace?scenario=<id>` returns the stored `trace.v1` document of that
scenario. Traces are stored compressed with the SHA-256 of their canonical JSON
([ADR-0016](../adr/0016-run-sandbox-and-trace-storage.md) §2), checked on every read: a mismatch is
`500 internal_error` and the trace is never served. When the request accepts gzip the stored
bytes are sent as they are with `Content-Encoding: gzip`. Traces are immutable.

## 8. Audit events

`run.created` and `run.cancelled` (actor, organisation, run id, program hash, plant).

## 9. Out of scope

User-defined plants (B10), deleting runs or programs (Candidate), comparing two
runs (F4 Candidate), staff actions on runs (B13: cancel only, never the outcome).

## 10. Agent variant (B5)

POST /v1/runs also accepts `{"mode":"agent","spec_version_id":"<uuid>","plant_id":"tank-fill-drain"}`.
Omit plant_id for level 1 (`specification`, scripted inputs without physics, internal
bench id `spec-bench`). A reference plant gives `reference_plant`. The version must
belong to the active organisation (404). An incompatible map returns 422.
Manual requests retain the default mode and required program and plant.
Agent runs pin spec_version_id and verification_level. Program id and hash, and the
report program, can be null before generation or on an early stop.

The existing queue claims once. During compiling the agent generates Structured Text.
An agent may return from simulation to compiling for repairs. Each round creates a
draft version labelled “Draft — requires engineer review”. At most five rounds run.
At the cap select the compiled attempt with fewest failing checks (earliest tie),
or the first compile failure if none compiled. Report its real result with
`provenance.stop_reason=round_cap`. A blocked call ends in error with budget_exhausted,
ai_paused or provider_error (§10a). Never issue a verdict on missing evidence.
See [agent.v1](agent-tools.md) for reads and [io-spec.v1](io-spec.md) for confirmation.

## 10a. Pinned model settings and unusable answers (added in B7, 2026-12-23)

**Pinned settings.** An agent run stores the settings it was created with in `agent_config`: provider, model,
prices, prompt version, output limit, call timeout, round cap and ladder retries. Every call and every
decision of the run reads them, so changing the server's settings while a run waits or works does not change
that run. They are written once; a database trigger rejects any change. `agent_config` is internal: no
endpoint returns it. A run created before B7 has none and uses the server's current settings.

**A model that gives no usable program** is not an outage, and the two are reported apart:

| What happened | Category |
| --- | --- |
| The provider could not be reached, timed out or refused the request, after its retries | `provider_error` |
| The provider answered, but no answer could be used: cut off, refused by the model, not one complete tool call, not readable, or still an invalid ladder after the run's three extra calls | `no_usable_program` |

- In round 1 there is no program, so the run ends `error` / `no_usable_program`. Nothing is concluded about a
  program.
- In a later round the run already has verified attempts. It then ends with the best of them, chosen as at the
  round cap, with its real result and `provenance.stop_reason=no_usable_answer`. Such a run is `failed`, never
  `passed`: a passing attempt would have ended the run earlier.

## 10b. Scripted model (added in F7, 2026-12-23)

The scripted model ([agent.v1](agent-tools.md), development and CI only) answers from stored programs. A
result made with it says nothing about an AI, so the product always says so. `scripted` is a boolean or null on
a run (`GET /v1/runs`, `GET /v1/runs/{id}`), on its report, on the report's program and on every program version:

| Value | Meaning on a run | Meaning on a program version |
| --- | --- | --- |
| `true` | Created with the scripted model | Written by the scripted model |
| `false` | Manual, or created with a real model | Written by an engineer or a real model |
| `null` | An agent run from before the settings were pinned (B7) | Written in such a run |

- **Fixed at creation.** A run's value comes from its pinned `agent_config` (§10a), never from the server's
  current settings. A program version stores its own value when the run saves it, because it can outlive the
  run. Both are protected by the database triggers that already keep runs and versions from changing.
- **Null is shown as "Model not recorded".** It is never read as "a real model".
- Migration `0010` filled the value of existing versions from the runs and benchmark runs that wrote them.

## 11. Benchmark runs (internal, added in B7, 2026-12-23)

The benchmark ([`benchmark.v1`](benchmark.md)) uses the same queue, executor, sandboxes and judge as every
other run. Its tasks are not in the plant catalogue, so the runs module has one more way in,
`RunService.create_benchmark`, called only by the evaluation module:

- It takes a loaded, checked plant definition and stores it with the run. The run is verified against exactly
  that document, whose hash is `plant_version`.
- `verification_level` is `benchmark_task`.
- It does not count against a member's run quotas. The evaluation module runs one benchmark at a time and
  submits a run only when no member's run is queued.
- An agent run may retry a round's simulation up to two times after a sandbox, runtime or trace failure, with
  the same program. The count is in `provenance.simulation_retries`. A member's run still ends `error` at once,
  as §3 says.
- No route creates one, and `POST /v1/runs` has no field that reaches this path.

## 12. Long runs on real process times (added in B9, 2026-12-23)

A plant with `rig_time_of` ([`plant.v1`](plant-format.md) §13) has the real process times of a machine, so its
scenarios take minutes ([ADR-0020](../adr/0020-verify-rig-times-in-real-time.md)). A run on it is a **long run**
(`lane: "long"`). It proves the same as any other run, at the times the machine works with. Only the following differs.

**The same logic must have passed first.** `POST /v1/runs` on such a plant needs a program version in the same project
that

1. has a `passed` run on the **current** version of the base plant, and
2. has the **same logic** ([`ladder.v1`](ladder-model.md) §4): only the values of its named times may differ.

Otherwise it answers `409 conflict` with `details` `[{"reason": "same_logic_not_passed", "plant_id": "<base plant>"}]`,
and no run is stored or counted. The version and run that were found are kept in
`provenance.same_logic_as` (`program_id`, `version`, `run_id`).

**Its own lane.** Long runs have their own stream, their own worker process
(`python -m aiplc_worker long-runs`), their own limit per user (§5) and their own cap on the time limit,
`AIPLC_LONG_RUN_TIME_LIMIT_MAX_SECONDS` (two hours). A long run never takes a run worker from another run. Without
that worker it stays `queued`.

**Order and end.** The shortest scenario runs first. Each trace is judged when it arrives, and the first failed
scenario ends the run:

| Status | Stored |
| --- | --- |
| `passed` | Every scenario and its trace, all passed |
| `failed` / `assertions_failed` | The scenarios that ran, with their traces. Exactly one failed, the last. The report shows the others as `not_run` |

The database trigger enforces both rows, for runs of this lane only.

**Live view.** A long run sends one sample a second instead of ten, in one event about every 2 s, so an hour stays small
enough to replay. A short press may be missing from the live view. The stored trace always has every step.

**Who can use it.** Manual runs only. The agent, the specification stage and the benchmark refuse a plant with real
process times: they work on its base plant.

See [plant-composer.v1](plant-composer.md) for agent runs pinned to level 2.

## Platform controls (B13)

Deny new runs with 403 runs_paused, new agent work with 403 ai_paused, and new
work in suspended organisations with 403 organization_suspended. Running jobs
survive intake pause. AI pause still stops the next model call. See admin.v1.
