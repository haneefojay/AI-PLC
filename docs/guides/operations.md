# Local operations and incident response

Use a local checkout with [development setup](development.md), Docker, synthetic users and
Mailpit. Run commands at the repository root. Keep provider keys and the Sentry DSN empty,
set `AIPLC_AI_FAKE=true` and keep the global budget at zero. Do not attach a real controller.
See the [B12 evidence and outstanding risks](../evaluation/b12-local.md) before any deployment.

## Back up and recover

Run `make backup-local` once, or keep `make backup-daily` running under local supervision.
The latter runs immediately, waits 24 hours after success and retries failures after an hour.
It uses the Compose Postgres service and database `aiplc`. To practise on a disposable database
use `uv run python scripts/local_backup.py --database aiplc_load` after the load exercise.
Only use a local Docker context. Allow space for the dump and an uncompressed 2 GiB restore.

Each PostgreSQL 17 custom dump gets a SHA-256 sidecar. The job restores to a new, networkless,
temporary Postgres container, checks organisation ownership, staff email and MFA status, evidence for passing runs,
integrity triggers and every decompressed trace hash. Compare the printed migration, account,
staff, audit, project and run counts with the source. A failed check sets a failure marker.
Only a verified directory is promoted under `var/backups/<database>/<UTC timestamp>/`.
The job keeps the seven most recent verified generations per database. To recheck one, use
`make verify-backup DUMP=var/backups/aiplc/<timestamp>/database.dump`.
Run `python3 scripts/test_local_backup.py` for the isolated corruption and expiry tests.

Dumps contain personal data and credentials in hashed or encrypted form. Use encrypted local
storage with owner-only access. The checksum detects corruption. Anyone with write access
could replace both files. Restore only trusted dumps. This drill skips database grants and
object owners. It does not back up Redis, Docker images, host configuration or encryption keys.

For an incident, stop intake and writes, preserve the affected database, select a known-good
generation and verify it. Restore into a separate private environment with outbound mail,
AI and rig access disabled. Recover the matching `AIPLC_SECRETS_KEY` from separate custody,
apply migrations and re-establish least-privilege grants. Verify staff roles and memberships,
check a known report and audit record, and reconcile deletions, suspended accounts, queued
work, mail and deployments since the snapshot before starting workers. Revoke restored
sessions. Exercise the golden path on staging and record elapsed time and lost writes.
Switch traffic only after approval. Retain the prior environment offline for rollback.

**Retention proposal for review.** Leave existing audit and verified trace history intact.
Keep traces with their reports. Account deletion removes the personal workspace after seven
days, subject to the [safety checks](../specs/account-data.md). Shared reports survive.
For hosting, review encrypted off-host daily backups, seven daily generations, an erasure
record for restores, a 90-day security log window and a process for legal holds. Agree
jurisdiction, access review, exceptions, recovery time and data loss targets before applying
any expiry to append-only data. Seven local generations do not guarantee seven days.

## Monitor locally

Set `AIPLC_METRICS_DIRECTORY=var/metrics` for one API process, then run `make api` and
`make worker`. In another terminal export a unique `GRAFANA_ADMIN_PASSWORD` and run
`make monitoring`. Use [Prometheus targets](http://127.0.0.1:9090/targets),
[alerts](http://127.0.0.1:9090/alerts) and [Grafana](http://127.0.0.1:3101/d/zoralogic)
(user `admin`). Stop with `make monitoring-down`. Keep the ports on loopback. The read-only
metrics service serves only the aggregate file. Refresh and scrape intervals are 15 seconds.

- Check sample age before interpreting an empty queue. Worker and sandbox indicators measure
  the normal run worker's sweep and reaper heartbeats. Check the mail and long-run workers
  separately. A healthy heartbeat alone cannot prove a controller is working.
- Loop pass ratio counts passed and failed agent decisions. Cost per run divides this month's
  settled, run-linked charges by the number of distinct charged runs. Budget use includes
  reservations. Missing denominators show no value. Backup gauges follow `var/backups/aiplc`.
- Run `make test-alerts` to replay the local alert fixtures. No external paging is configured.
  Leave `AIPLC_SENTRY_DSN` empty unless an approved endpoint is available. The optional error
  client sends a fixed operation and exception class without request bodies, stack frames,
  exception text or user context. Check the local transport in `apps/api/tests/test_metrics.py`.

## Browser errors and policy changes

Leave `NEXT_PUBLIC_SENTRY_DSN` empty for local work. Only supply an approved public HTTPS
project DSN at web build time. Use the form `https://PUBLIC_KEY@HOST/PROJECT_NUMBER`.
The build adds that origin to CSP connect-src. The secure browser sends a Sentry envelope
with a random event ID, a fixed operation and an allowlisted error class. No credentials,
referrer, exception message, stack, account or PLC data are included in the payload.
The receiver can see network metadata including the IP address. Review retention and
disclosure before enabling it. Rebuild with the variable empty to turn reporting off.

For release, replace both dated drafts in `docs/product` with approved, newly dated texts.
Update TERMS and PRIVACY in the identity module's `services/data.py`. Record the
approved pair in APPROVED_VERSIONS only after review. Production API startup refuses a
draft date or a missing or mismatched approval. Publish the
matching web build and API together. Check the displayed documents, a stale submission,
renewed acceptance and history on a disposable account. Do not reuse the draft versions.
See [F12 checks](../evaluation/f12-local.md) and keep beta invitations closed until P12 clears.

## Triage and containment

1. Record UTC time, environment, alert, last healthy sample and incident reference. Check
   the staff overview, audit events, worker logs and outstanding reservations. Keep tokens,
   prompts, code and raw traces out of incident notes. Preserve evidence privately.
2. From the console use a recent TOTP proof and a ticket reference. Suspend a compromised
   account, end sessions or cancel affected runs. Administrators can pause AI or run intake.
   Check queued and active work separately. Follow the physical emergency-stop procedure
   at the rig for a safety concern. A software pause cannot stop a controller.
3. If the console is unavailable use the [server commands](development.md) on a restricted
   operator account. Check the environment first. Examples for a confirmed incident follow.

```sh
uv run aiplc-admin overview
uv run aiplc-admin list-staff
uv run aiplc-admin pause ai --confirm "pause ai" --reason "Incident 412"
uv run aiplc-admin pause runs --confirm "pause runs" --reason "Incident 412"
uv run aiplc-admin revoke-sessions member@example.com --reason "Incident 412"
uv run aiplc-admin suspend-user member@example.com --reason "Incident 412"
uv run aiplc-admin revoke-role operator@example.com --reason "Incident 412"
uv run aiplc-admin audit
```

4. For wider compromise, `revoke-sessions --all --confirm "revoke all sessions" --reason "Incident 412"`
   ends even the operator's session. Rotate affected credentials. Preserve the previous
   encryption key for controlled re-encryption and recovery. Only the server CLI can grant
   access with `grant-role operator@example.com support --reason "Duty rota 413"`. Check
   verified email, TOTP, role and recorded actor. Use administrator only where required.
5. For a stalled queue check Postgres, Redis, worker heartbeats, host resources and Docker
   capacity. Restart the affected worker, let maintenance mark lost runs and reap its own
   containers, then verify stream acknowledgements and exactly one outcome per run. Never
   flush a live queue. Inspect deferred deletions and mail receipts. An undelivered deletion
   notice cancels the request at expiry if no dispatch receipt exists. For a spending alert
   reconcile the ledger with the provider and confirm the approved cap before resuming.
6. After a successful synthetic run, use `reactivate-user` if appropriate and
   `resume runs --confirm "resume runs"` or `resume ai --confirm "resume ai"` with a reason.
   Confirm the audit trail, monitor errors and backlog, and document impact and follow-up.

## Security and load checks

Use [the edge example](../../infra/ops/edge.conf) at the directly connected reverse proxy.
It replaces client forwarding headers. Run `bash scripts/test-local-proxy.sh` to verify this
against an echo upstream. For hosting terminate TLS there, limit hostnames, block direct
web/API ingress, configure trusted proxies and origins explicitly, and test rate limits,
administrator networks and audit addresses through the complete deployed chain.

Run `bash scripts/scan-local.sh` for dependencies or append local image references for image
scans. The weekly and manually dispatched security workflow builds and scans the full stack.
Resolve or formally review every critical finding before rollout.

The load target **empties the dedicated local database and Redis DB 11**. Reserve them
exclusively. Build the compiler and sandbox, pull the pinned runtime and start local services.
With the development database URL exported and ending in `/aiplc`, run the profiles separately.

```sh
export AIPLC_TEST_DATABASE_URL="${AIPLC_DATABASE_URL}_load"
export AIPLC_TEST_REDIS_URL=redis://127.0.0.1:6379/11
POOL_SIZE=1 make load-local
# On a larger machine
POOL_SIZE=2 make load-local
```

Locust drives a loopback API and polls a staff overview while the pool drains. Only the
fixture increases concurrent intake and allows extra time for Docker startup. Keep the
one-worker laptop default. Use `make integration-runs` separately for cancellation and
worker-loss drills. Re-run on the intended host before setting beta quotas.
