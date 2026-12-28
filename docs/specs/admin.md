# Platform administration (admin.v1)

B13 · ADR-0018 · Accepted 2026-12-27

## Access and operations

The generated OpenAPI document (admin tag) defines JSON shapes. S allows support and
administrator, A only administrator. Organisation roles confer no access. Check session
(401 unauthorized), platform role (404 not_found), enabled MFA and a session proof
within 30 minutes (403 mfa_setup_required or mfa_required), then permission (403 forbidden).
A recovery code permits reads only. Every write requires TOTP within ten minutes
(403 totp_required), a nonblank reason up to 200 characters, and trusted Origin.
Switch writes require confirmation equal to "pause ai", "resume ai", "pause runs" or
"resume runs". Revoking all sessions requires "revoke all sessions". Invalid bodies give
422 validation_error. Limit each operator to 120 requests/minute (429 rate_limited).
AIPLC_ADMIN_ALLOWED_NETWORKS optionally restricts access to trusted client CIDRs.
Never target a staff account with a web write. Global revocation preserves only the acting session.
The banner uses the two staff expiry timestamps in [auth.v1 §7.7](auth.md#77-current-user-me).
On a challenge, reauthenticate by code, refresh Me and retry the rejected operation once.
Only the server CLI may grant or revoke roles, with verified email and TOTP required to grant.

| Endpoint                                             | Role | Purpose                                              |
| ---------------------------------------------------- | ---- | ---------------------------------------------------- |
| `GET /v1/admin/overview`                             | S    | Counts, health and spend against budget              |
| `GET /v1/admin/users`                                | S    | Search users (email prefix, id, status); paginated   |
| `GET /v1/admin/users/{user_id}`                      | S    | User detail (audited view)                           |
| `POST /v1/admin/users/{user_id}/suspend`             | A    | Suspend; revokes every session                       |
| `POST /v1/admin/users/{user_id}/reactivate`          | A    | Reactivate                                           |
| `POST /v1/admin/users/{user_id}/sessions/revoke`     | S    | End all of the user's sessions                       |
| `POST /v1/admin/users/{user_id}/verification-email`  | S    | Resend the verification email                        |
| `POST /v1/admin/users/{user_id}/password-reset-email`| S    | Send the standard reset email                        |
| `POST /v1/admin/users/{user_id}/mfa-reset`           | A    | Start a support-led MFA reset                        |
| `DELETE /v1/admin/users/{user_id}/mfa-reset`         | A    | Cancel a pending MFA reset                           |
| `PUT /v1/admin/users/{user_id}/limits`               | A    | Set or clear per-user limit overrides                |
| `GET /v1/admin/organizations`                        | S    | List and search organisations                        |
| `GET /v1/admin/organizations/{organization_id}`      | S    | Organisation detail (audited view)                   |
| `POST /v1/admin/organizations/{organization_id}/suspend` | A | Suspend; cancels queued runs                       |
| `POST /v1/admin/organizations/{organization_id}/reactivate` | A | Reactivate                                       |
| `PUT /v1/admin/organizations/{organization_id}/limits` | A  | Set or clear per-organisation limit overrides        |
| `GET /v1/admin/runs`                                 | S    | Platform-wide run list (metadata)                    |
| `GET /v1/admin/runs/{run_id}`                        | S    | Run metadata (no program, spec, prompts or trace)    |
| `POST /v1/admin/runs/{run_id}/cancel`                | A    | Cancel a queued or running run                       |
| `GET /v1/admin/usage`                                | S    | Spend by day, organisation, provider and model       |
| `PUT /v1/admin/usage/budget`                         | A    | Set the global monthly AI budget                     |
| `GET /v1/admin/switches`                             | S    | AI calls and new runs: on or paused                  |
| `PUT /v1/admin/switches/{switch}`                    | A    | Pause or resume (typed confirmation)                 |
| `POST /v1/admin/sessions/revoke-all`                 | A    | End every session except this one (typed confirmation) |
| `GET /v1/admin/registration`                         | A    | Registration mode                                    |
| `PUT /v1/admin/registration`                         | A    | Set `open`, `invitation` or `closed`                 |
| `GET /v1/admin/beta-invitations`                     | A    | List beta invitations                                |
| `POST /v1/admin/beta-invitations`                    | A    | Invite an email address                              |
| `DELETE /v1/admin/beta-invitations/{invitation_id}`  | A    | Revoke                                               |
| `GET /v1/admin/deployments`                          | S    | Targets and deployments (read-only)                  |
| `GET /v1/admin/audit`                                | S    | Search the audit log                                 |
| `GET /v1/admin/staff`                                | S    | List staff (read-only; roles change only by command) |

## Reads and integrity

Use standard `limit` and `cursor` pagination (20 by default, up to 100). Deployment targets
have an independent `target_cursor`. All times and reporting days use UTC.

- Users accept an email prefix or exact user UUID in `q`, and `status` of `active`
  (unsuspended), `suspended` or `unverified`. Organisations accept a name prefix in `q`.
- Runs filter by `status`, `organization_id`, `mode`, `since` (inclusive creation time)
  and `until` (exclusive). Supply timestamps with offsets.
- Audit filters by exact `event_type`, `organization_id` and `user_id` (actor or subject).
  The result includes reasons, search terms, targets and OS users only for staff events.
- Usage takes `month` (any date within the month, default current) and `organization_id`.
  It aggregates USD by day, organisation, provider and model, separating outstanding
  reservations. Budget and account totals count reservations until settlement.
- Availability means at least one successful run-worker queue sweep or sandbox inspection
  respectively in the previous 150 seconds. Missing evidence means unavailable.
  Counts by status omit zero entries. Activity uses session last-seen timestamps.

Only ADR-0018 §4 metadata may leave the service.
Never serialize arbitrary audit details, content, secrets or credentials.
The only run mutation is cancellation. Finished runs give 409 conflict. A committed
cancellation wins over subsequent attempts to finish with a verdict.

## Writes

Return 204 on success. Use 404 for missing subjects and 409 for state conflicts.
Limits take key (runs.daily, runs.concurrent or runs.long_concurrent) and value
(nonnegative integer, null clears). Budget takes monthly_usd. Switches take paused.
Registration takes mode (open by default, invitation or closed). Invitations take email.
Example switch body for PUT /v1/admin/switches/ai

```json
{"paused":true,"reason":"Monthly allocation reached","confirmation":"pause ai"}
```

Write exactly one admin event per action in the transaction, with actor, subject,
reason and request context (OS user for CLI). Event names have prefix admin. and suffix
role.granted, role.revoked, user.suspended, user.reactivated, user.sessions_revoked,
user.verification_sent, user.password_reset_sent, user.mfa_reset_started,
user.mfa_reset_cancelled, user.limit_changed, organization.suspended, organization.reactivated,
organization.limit_changed, run.cancelled, usage.budget_changed, ai.paused, ai.resumed,
runs.paused, runs.resumed, sessions.revoked, registration.changed, invitation.created or
invitation.revoked. Record admin.viewed on user and organisation detail and every search
including filters. Plain lists and overview need no view event. Send notifications after
commit for suspension, reactivation, session revocation, recovery transitions and role changes.
See auth.v1 for customer actions. Read policy from the database on each check to take effect
immediately. Never grant staff deployment rights.

## B12 deletion

Administrator write POST /v1/admin/users/{user_id}/deletion follows [account data](account-data.md).

User detail includes deletion_pending (boolean). While true, show the pending state and
withhold duplicate scheduling and unavailable recovery or notification actions. A request
revokes sessions immediately. Only an administrator may schedule it.
