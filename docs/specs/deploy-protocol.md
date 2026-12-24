# `deploy.v1`: targets, deployments and the I/O board

- **Version:** 1 · **Status:** Accepted (2026-12-23) · **Phase:** B9 · **Consumed by:** web (F9), firmware
- **Related:** [ADR-0009](../adr/0009-deploy-through-runtime-adapter.md) ·
  [ADR-0011](../adr/0011-hardwired-emergency-stop-on-reference-rig.md) ·
  [ADR-0021](../adr/0021-deploy-on-site-with-a-fail-safe-board.md) · [`runs.v1`](runs.md) · [`auth.v1`](auth.md) ·
  [`plant-format.md`](plant-format.md)
- **Source of truth for shapes:** [`schemas/target-profile.schema.json`](../../schemas/target-profile.schema.json)
  for the profile, `apps/api/openapi.json` (tags `deployments`, `audit`) for the endpoints.

A **target** is one controller at one **site**: a PLC runtime and its I/O board. A **deployment** puts one verified
program version on a target, after a person at the rig approves it.

## 1. Target profile

```json
{
  "version": 1,
  "name": "Wastewater rig",
  "plant": "wastewater-rig",
  "board": { "type": "arduino-mega-2560", "baud": 115200, "slave_id": 1, "watchdog_ms": 500 },
  "points": [
    { "tag": "ESTOP", "type": "BOOL", "direction": "input", "address": 2, "pin": null, "true_level": null, "pull_up": null },
    { "tag": "TURBIDITY", "type": "INT", "direction": "input", "address": 0, "pin": null, "scale": null },
    { "tag": "P1_FEED", "type": "BOOL", "direction": "output", "address": 0, "class": "actuator", "pin": null, "on_level": null }
  ]
}
```

| Field | Rules |
| --- | --- |
| `name` | 1 to 80 characters, shown in the approval |
| `plant` | The repository plant that stands for the hardware. A plant with scaled times (one that a rig-time plant names in `rig_time_of`) is refused |
| `board.type` | `arduino-mega-2560`, or `simulated` (the simulated board, which has no pins) |
| `board.baud`, `slave_id` | Serial settings, compiled into the firmware |
| `board.watchdog_ms` | 200 to 2000. How long the board waits for an output command before it switches off (§7) |
| `points` | One entry for each I/O point of the plant, 1 to 192 |
| `pin` | The Mega's pin: a digital pin 2 to 69 or an analog pin `A0` to `A15` |
| `true_level` | Inputs: the electrical level (`low` or `high`) at which the tag is TRUE |
| `pull_up` | Inputs: whether the pin's internal pull-up is on |
| `on_level` | Outputs: the electrical level that switches the output on. Relay modules are often `low` |
| `scale` | INT inputs: `{adc_min, adc_max, value_min, value_max}`, a straight line from the reading (0 to 1023) to the tag |

**Blank values.** `pin`, `true_level`, `pull_up`, `on_level` and `scale` may be `null` while a circuit is being designed.
Nobody guesses one: a target with a blank value can be registered, and nothing can be deployed to it. The
firmware generator refuses it too. Pins 0 and 1 carry the serial link and are never allowed.

**Outputs of type INT** are not supported on the Mega in version 1.

**Versions.** Changing a target creates a new version. A version is never edited or deleted. It has a number (1, 2, 3 …)
and a `profile_sha256` over its canonical JSON.

The runtime's address and the board's port are not in the profile. They are settings of the site (§8).

## 2. Compatibility

A run can be deployed to a target when all of these hold. Each problem has a stable `reason`.

| `reason` | Problem |
| --- | --- |
| `run_not_passed` | The run did not end `passed` |
| `wrong_plant` | The run verified the program on another plant than the target's |
| `plant_changed` | The plant has a newer version than the one the run used |
| `scripted_program` | The scripted model of development wrote the program |
| `io_mismatch` | The profile's points differ from the plant's I/O map, the program uses an address that is in neither, or its name and addresses cannot be read (a pragma, for example) |
| `estop_not_fail_safe` | An E-stop input of the plant is not normally closed (`active: low`) |
| `blank_values` | The profile has a blank value (a `simulated` board needs none) |

A program whose process times changed is another program version. It has no passed run, so it cannot be requested.
**No endpoint accepts a process time.**

## 3. Lifecycle

```text
requested ─► approved ─► deploying ─► running ─► stopped
    │            │            │
    ├─► expired  │            └─► failed
    └────────────┴────────────┴─► stopped
```

| Status | Meaning |
| --- | --- |
| `requested` | A member asked for it. It expires after 24 hours |
| `approved` | A person at the rig approved it. The site worker has not started yet |
| `deploying` | The site worker is replacing the program on the runtime |
| `running` | The runtime confirmed that this program runs |
| `failed` | The deployment did not finish. `failure` says why |
| `stopped` | It ended without a fault. `stop_reason`: `member` (a member stopped it), `withdrawn` (before it was started) or `replaced` |
| `expired` | Nobody approved the request in time |

- A target has at most one deployment that is `approved`, `deploying` or `running`, except that a running one stays
  `running` until its replacement stops it.
- A final status (`failed`, `stopped`, `expired`) never changes. The database refuses every other transition and
  every change to what was requested or approved.
- `running` says what we last commanded and confirmed. Whether it is true now is the target's status (§5).

`failure`: `approval_outdated` (the run, the plant or the target changed since the approval), `runtime_unreachable`,
`stop_failed` (the old program did not stop), `compile_failed`, `program_changed` (the
hash is not that of the run), `toolchain_changed` (the compiler or runtime differs from the run's), `build_failed`,
`start_failed`, `worker_lost`, `internal`.

**Deploying.** The site worker does this, in order.

1. **Prepare.** Check that nothing changed since the approval; check the source's SHA-256; compare the runtime's version
   and the compiler's with those of the run; compile the stored source. A failure here touches nothing: the old
   program runs on.
2. **Replace.** Stop the running program and wait for the runtime to confirm; mark the old deployment `stopped`
   (`replaced`); load the new program; start it; read from the runtime that this program runs. After a failure here
   the worker stops the runtime and clears it as in §6. The old program is not started again.

When the old program does not stop (`stop_failed`), the worker goes on trying to stop it.

**The site worker** reads what to do from the database, twice a second. A stop can therefore not be lost in a queue. One
worker runs for a site: a second one refuses to start. If it dies while deploying, the next one ends that deployment
`failed` (`worker_lost`) and leaves the runtime stopped.

## 4. Request and approval

1. **Request.** A member of the organisation names a run and a target. The request stores the program version, its hash, the
   run and the target version.
2. **Review.** At the rig, an owner or administrator asks for an approval token. The answer holds everything the
   approval covers: the program's name and version, its hash, the run, the target version, the program that will be
   stopped (or null), whether requester and approver are the same person, and the token's expiry.
3. **Approve.** The same person sends the token, types the program's name and version, and confirms that they are at the
   rig.

Asking for a token and approving both need, at that moment:

- the site instance, and a request that comes from the site's machine: otherwise `403 off_site`. See
  "At the rig" below;
- the role owner or administrator in the deployment's organisation: otherwise `403 forbidden`;
- a TOTP or recovery code entered on this session within the last 10 minutes ([`auth.v1`](auth.md) §7.4): otherwise
  `403 mfa_required`, or `403 mfa_setup_required` when the account has no TOTP.

**At the rig.** The browser talks to the web server, so the API sees the web server's address, not the browser's.
Next.js itself passes on whatever `X-Forwarded-For` a browser sends and adds nothing. The rig's computer therefore runs
the web app with `make site-web`. That server appends the address it saw and proves with `AIPLC_SITE_WEB_SECRET` (header
`X-Aiplc-Site-Proof`) that it did. A request counts as "at the rig" only with that proof, and only if every address it
passed is in `AIPLC_SITE_APPROVAL_ADDRESSES`. Without the proof the answer is `403 off_site`, also for a request straight to
the API. Nothing may stand in front of the site's web server that hides the caller's address, for example a tunnel that
ends on the same computer.

**The token** is 32 random bytes, stored as a hash, valid for 5 minutes and used once. It belongs to one deployment, one
person, one session and one program to replace. Asking again makes the older token useless. If the token is not valid, or
something it covers changed, the answer is `409 approval_changed` and the person reviews again. If the target has a
new version or the run no longer qualifies, the request can no longer be approved, and a new request is needed
(`409 conflict`).

A wrong program name or version answers `422 validation_error` and does not use up the token.

**The program's name** is the name after `PROGRAM` in its Structured Text, for example `wastewater_control`. Upper and
lower case count.

**Same person.** `same_person` is true when requester and approver are one person. It is in the review, in the
deployment and in the audit event.

**Platform staff** ([ADR-0018](../adr/0018-platform-administration.md)) never register a target, request, approve or stop.
One function decides who may act on deployments. B13, which adds staff roles, adds the refusal there, with a test for
each of the four actions. A person who gets a staff role needs another account for the rig.

## 5. Target status

The site worker reads the runtime every 5 seconds and stores the result. `GET /v1/targets/{id}/status` returns it.

| Field | Values |
| --- | --- |
| `checked_at`, `stale` | When it was read. `stale` is true after 20 seconds without news: the site worker or its machine is off |
| `runtime` | `running`, `stopped`, `fault`, `unreachable` |
| `program` | `deployed` (the program of the running deployment), `cleared` (the empty program of §6 or none), `other`, `unknown` |
| `board` | `ok`, `no_signal`, `unknown` |
| `runtime_version` | The version the runtime reports |
| `board_type` | From the target's current version, so the page can say that a board is simulated |

**`board`.** The runtime reports no link state. The board is `ok` when at least one normally closed input reads as closed,
because a lost link and a latched board read as 0 everywhere. When every normally closed input reads open, it is
`no_signal`: the link is lost, the board is in its safe state, or every one of those buttons is pressed. A plant with
the E-stop as its only normally closed input therefore shows `no_signal` while it is pressed. When the program does not
run, it is `unknown`.

## 6. Stop

- Any member of the organisation can stop, from any instance. It needs no code, password or typed text.
- A stop works in `requested`, `approved`, `deploying` and `running`. Stopping twice returns the deployment unchanged.
- `requested` and `approved` become `stopped` at once. For `deploying` and `running` the answer is `202` with
  `stop_requested_at` set, and the status becomes `stopped` when the runtime confirms.
- `stop_state` is null, `requested`, or `unconfirmed` when there was no confirmation for 10 seconds. The page then says:
  use the emergency stop. The site worker goes on trying.
- **A stop is for the whole rig.** Stopping a deployment that is `deploying` or `running` stops the runtime, whichever
  program it runs, and withdraws a replacement that was approved. Otherwise the replacement would start right after the
  stop.
- **Confirmed** means that the runtime reports a state in which nothing runs. A runtime whose program crashed reports an
  error, also after a stop. The worker then loads and starts the empty program (below), and takes the runtime's report
  that this one runs as the confirmation.
- **Stopping never starts another program.** After the stop, the site worker loads an empty program with no I/O and does
  not start it. The runtime starts its last program by itself when it boots, so without this a stopped program would
  be back after a power cut. `cleared` is false while the runtime may still hold the program, and true once it does not.

## 7. The I/O board

The runtime is the Modbus master and the board is a slave ([ADR-0004](../adr/0004-plants-as-modbus-slaves.md)): RTU over
USB for the Mega, RTU or TCP for the simulated board. Tables and addresses are those of the plant.

| Function | Use |
| --- | --- |
| 1, 2, 4 | Read coils, discrete inputs, input registers |
| 5, 15 | Write coils |

Tables start at address 0 and end at the highest address in the profile, at most 63 for bits and 31 for registers. An
address in between that no point uses reads 0. A register is the converter's reading on the straight line of `scale`,
from 0 to 32767. It is not limited to `value_min` and `value_max`, so a program can see that a sensor is out of range.

Other functions answer exception 1, an address outside the profile exception 2, a wrong count or value exception 3. A
frame with a wrong checksum or another slave id gets no answer.

**Safe state.** The board is in one of two states.

- **Latched.** Every output is off, lamps included. Every input and register reads 0. Output commands are answered and not
  carried out.
- **Released.** Outputs follow the commands and inputs are read from the pins.

It is latched after power-up and reset. It latches when `watchdog_ms` pass without a valid command that writes **every
output**. A request with an error does not count.

It is released when both are true, in this order:

1. The master has read the zeros for 500 ms, counted from its first read of every E-stop input after the latch. The
   count starts again when 250 ms pass without such a read, because an answer may then have been lost. The program has
   now seen its E-stop pressed.
2. After that, a command writes every output and **every actuator in it is off**. Lamps may be on.

**Why the zeros first.** Between two steps, for example while the tank settles, a program commands every pump off without
being reset. A board that only waited for "all off" would let that cycle go on after the link returns.

**What this relies on.** The program stops on its E-stop input and waits for START. Every verified program was tested for
the first (`SR-ESTOP`). The rig's plant tests the second (`A23`).

**One core.** The rules of this section are one C++ file without Arduino code (`firmware/mega-io/src/`). The Mega runs
it, and the simulated board runs the same file on the PC. The Mega's own watchdog resets the board if the firmware hangs.

**During a reset** the Mega's pins are inputs, for about 1 to 2 s until the firmware runs. The circuit must hold each
output off then, with a resistor to its off level. The bench checklist tests it.

**A build without pins.** `aiplc-sim board-map --no-pins` makes a map for testing the serial link before anything is
wired. The firmware then touches no pin except the Mega's own lamp, and reads every button as not pressed.

**Blank pins.** The generator refuses a profile with a blank value. The build stops without a generated pin map, and the
firmware checks the map again at start-up: if it is incomplete, it touches no pin and answers nothing.

## 8. Site settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `AIPLC_SITE_ID` | none | Marks this instance and its worker as the site. Lowercase letters, digits and `-`, 3 to 48 characters |
| `AIPLC_SITE_WEB_SECRET` | none | At least 32 characters, shared by the API and the web server at the rig. Without it nothing can be registered or approved |
| `AIPLC_SITE_APPROVAL_ADDRESSES` | `["127.0.0.1/32", "::1/128"]` | Networks a registration or an approval may come from |
| `AIPLC_SITE_RUNTIME_URL`, `_USERNAME`, `_PASSWORD`, `_CA_FILE` | none | The runtime at the rig |
| `AIPLC_SITE_BOARD_LINK` | none | `rtu:/dev/ttyRIG` or `tcp:host:port`, as the runtime sees it |

The site worker is `python -m aiplc_worker site`. `python -m aiplc_worker site-check` reads the runtime's version, the
board link, the target and the clock, and prints what is wrong.

`python -m aiplc_worker site-link-test` tries the link to the board with a small program that has no outputs. It refuses
while a program is deployed or a site worker runs, and clears the runtime afterwards
([guide](../guides/rig-serial-test.md)).

**The clock.** A TOTP code is made from the time, so it needs no internet, and it fails when the machine's clock is more
than about 30 seconds wrong. The check prints the time to compare with the phone.

## 9. Endpoints

Every endpoint needs a session and works in the active organisation. What belongs to another organisation answers
`404 not_found`. Lists use the pagination of the [API conventions](api-conventions.md) §6.

| Method and path | Who | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /v1/site` | member | none | `200 {"site_id", "on_site", "target_id"}`: whether this instance is a site, and whether this request comes from its machine | none |
| `GET /v1/targets` | member | none | `200` list of `Target` | none |
| `POST /v1/targets` | owner, admin; on site | `profile` | `201 Target` | `403 off_site`, `403 forbidden`, `409 conflict` (the site has a target), 422 |
| `GET /v1/targets/{target_id}` | member | none | `200 Target` | 404 |
| `POST /v1/targets/{target_id}/versions` | owner, admin; on site | `profile` | `201 Target`, or `200` when nothing changed | as above, 404, `409 conflict` (a deployment is approved or deploying) |
| `GET /v1/targets/{target_id}/status` | member | none | `200 TargetStatus` | 404 |
| `POST /v1/deployments` | member | `run_id`, `target_id` | `201 Deployment` | 404, `422 not_deployable` with a `reason` for each problem |
| `GET /v1/deployments` | member | `?project_id`, `?target_id`, `?limit`, `?cursor` | `200` list of `Deployment` | none |
| `GET /v1/deployments/{deployment_id}` | member | none | `200 DeploymentDetail` (with `history`) | 404 |
| `POST /v1/deployments/{deployment_id}/approval-token` | owner, admin; on site; code | none | `201 ApprovalReview` | 403 (§4), 404, 409 |
| `POST /v1/deployments/{deployment_id}/approve` | owner, admin; on site; code | `token`, `program_name`, `program_version`, `at_rig: true` | `202 Deployment` | 403 (§4), 404, `409 approval_changed`, 409, 422 |
| `POST /v1/deployments/{deployment_id}/stop` | member | none | `202 Deployment` | 404, `409 conflict` (failed or expired) |
| `GET /v1/audit?entity=deployment` | member | `?entity=target`, `?deployment_id`, `?limit`, `?cursor` | `200` list of `AuditEntry` | 422 |

`Target`: `id`, `site_id`, `version`, `profile_sha256`, `profile`, `blank_values`, `created_at` (of this version), and
`changed_by`. `ApprovalReview`: `deployment`, `profile`, `replaces` (a `Deployment` or null), `same_person`, `token`,
`expires_at`.

`Deployment`: `id`, `project_id`, `target_id`, `target_name`, `target_version`, `board_type`, `program_id`, `program_name`,
`program_version`, `program_sha256`, `run_id`, `status`, `failure`, `stop_reason`, `stop_state`, `cleared`, `replaces` (the
deployment it replaced, or null), `requested_by`, `requested_at`, `expires_at`, `approved_by`, `approved_at`, `same_person`,
`stopped_by`, `stop_requested_at`, `started_at`, `ended_at`. A person is `{"user_id", "display_name"}`, and both are null
after the account was deleted.

The **draft label** of a program and its report does not change. An approval covers one deployment, not the program.

## 10. Audit events

Written in the same transaction as the change, to the append-only `audit_events` table.

`target.registered` · `target.changed` · `deployment.requested` · `deployment.approved` · `deployment.replaced` ·
`deployment.running` · `deployment.failed` · `deployment.stop_requested` · `deployment.stopped` · `deployment.expired`

Each deployment event has the deployment, program version and hash, run, target and target version.
`deployment.approved` also has `requested_by`, `same_person`, `mfa_method` (`totp` or `recovery_code`), and the
deployment it replaces. `AuditEntry` never contains an IP address or a user agent.
