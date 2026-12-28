# B12 local hardening review

27–28 December 2026 · **Partial** · [Repeat the drills](../guides/operations.md)

The review covers the local checkout, synthetic accounts, the scripted model and disposable
services. It cannot establish hosted capacity, email delivery, legal compliance or resistance
to all sandbox escapes. Hosting, budget and the outside beta remain on hold.

## Account and access controls

Use the ASVS 5.0 V6/V7 level 2 tables under [B3](../roadmaps/backend-roadmap.md)
as the baseline. The B3 deferrals carry forward.
The remaining areas below are a level 1 engineering review, pending the deployed review.

| Area | Evidence checked | Residual work |
| --- | --- | --- |
| Authentication and session lifetime | Identity tests cover password policy, throttling, TOTP, single-use recovery, session rotation, idle and absolute limits. B12 covers 7.4.2 on deletion. A request revokes every session, challenge and recovery, and blocks login. A cancellation neither restores a session nor clears suspension. | Check real domain cookies, TLS, time sync and mail delivery. |
| Access control and browser | The protected route sweep includes export, terms and deletion. Writes require trusted Origin. Export and self-deletion require recent authentication. Admin tests cover concealed routes, proof deadlines, support versus administrator, typed confirmation, reasons and audit. F13 remains a client of the same service checks. | Recheck console network restrictions at the deployed proxy. F12 must present the policy pair and turn on enforcement together. |
| Inputs, files and output | Typed request bodies and body limit, parameterised statements, explicit ZIP column selection and escaped scenario path components. A shared workspace selected in the UI does not change export scope. The browser confirms a fragment token with a POST. | Size storage and concurrency limits for large archives before hosting. |
| Data protection and logging | Hashed cancellation token, encrypted mail job, expiry and one-use tests. Failed dispatch prevents erasure. No-store downloads. Append-only audit records survive deletion. Synthetic error transport and label tests exclude exception text and account identifiers. | Review retained search terms, IPs, user agents, backup keys, provider processing and staff notice with the team. |
| Business logic and recovery | Duplicate acceptance is idempotent. Last-owner protection includes other pending deletions. Site guard blocks pending personal deployments. Purge rechecks and waits for work. Evidence hashes match before erasure. Tests cover staff authority, invitations bound to email, spend reservations and quotas. | Exercise cancellation with real domain mail and recovery after a hosted restore. |
| Configuration, network and isolation | The edge echo test replaces spoofed forwarding headers. Run isolation probes check loopback, denied connections, capabilities, seccomp, read-only root and privilege escalation controls for both containers. Compiler timeout cleanup removes a created container. | Keep Docker access restricted to trusted infrastructure. Separate daemon access, verify TLS and perform a staging isolation review. |

The import boundary permits only `admin` to use the eight cross-tenant `platform.py`
interfaces. The console and the server CLI share the staff actor checks. The server CLI
relies on restricted shell access. A staff role alone grants no membership or tenant
export. Individual profile and organisation detail access, searches and changes are
audited. General lists and aggregate views do not generate per-customer audit events.

| Interface | Reviewed data and authority |
| --- | --- |
| identity | Account, membership-related IDs and session metadata. Staff targeting safeguards, suspension, recovery and registration controls. Administrator deletion uses the self-service scheduler with a recorded reason. |
| organizations | Organisation summaries and membership roles, suspension and owner checks. |
| audit | Paged allowlist with reasons, search and actor metadata. No raw event payload. |
| projects | Counts only. |
| runs | Status, timing, counts, pause and cancellation. No source, trace or report bodies. |
| agent | Round counts only. |
| deployments | Target and deployment metadata, no hardware approval or actuation. |
| usage | Cost totals, limits, overrides, budget and AI switch. No customer prompts. |

## Dependency and image review

Trivy 0.69.3 scanned the lockfiles and deployment images for critical findings.
The lockfile scan was clear. Redis, Mailpit, and the selected Nginx, Prometheus and Grafana
images had no reported critical findings. Grafana was scanned from the registry.
The compiler rebuild removed npm's bundled cross-spawn (CVE-2026-137199).
The following **open release blockers** remain. Counts are per image and include
packages without an available fix. No findings were suppressed.

| Image | Critical results | Next action |
| --- | --- | --- |
| STruC++ | 4 including linux-libc-dev CVE-2026-143060, 157425, 157469 and zlib1g CVE-2023-45853 | Refresh the Debian base and review header and minizip applicability. Re-run compiler conformance. |
| Sandbox driver | 2 including libsqlite3-0 CVE-2025-7458 and zlib1g CVE-2023-45853 | Rebuild on a patched Python base and check replay equivalence. |
| OpenPLC v4.4.1 | 6 linux-libc-dev results, CVE-2026-139281, 143060, 146371, 157425, 157469 and 99362 | Verify host kernel separately. Validate an upstream replacement against the reference plants and rig before repinning. |
| Postgres 17 Alpine | 1 in gosu's Go standard library, CVE-2025-68121 | Track a rebuilt upstream image and re-run the restore drill. |

The [licence register](../architecture/third-party.md) records the added tools.
Retain upstream notices, keep the controller and compiler distribution review open and
confirm hosting obligations for Grafana and Redis. No licence or critical-risk waiver
is implied by a local test.

## Recovery and monitoring

A synthetic restore from `aiplc_load` at revision 0018 returned two accounts, one project,
one staff record, twelve audit events and five runs. Ten decompressed trace hashes matched.
The temporary database passed the ownership and trigger checks, including the staff email and MFA prerequisites. Disposable rotation
kept seven generations, left an unrelated unverified directory alone and rejected a changed
dump. The restore used no network. Staging permissions, off-host durability, point-in-time
recovery, key custody and recovery objectives remain unverified.

The local Sentry transport checked redaction. Prometheus read the API file through Nginx.
Promtool replayed all seven alerts. Grafana 13.4.1 provisioned twelve panels, passed its
data-source health check and returned a live queue sample. The Docker VFS driver exhausted
disk space starting the standard Grafana image. For this check the pinned amd64 image
layers were verified by digest and imported as one layer locally. The checked-in Compose
file uses the upstream digest. The first data-source query exposed a proxy conflict, fixed
by excluding the internal Prometheus hostname from proxying. No external error delivery
or paging was enabled.

## Worker load

Linux, four CPU quota, 16 GiB memory limit, rootless Docker with VFS, PostgreSQL 17,
Redis 8. One Locust driver enqueued short manual motor runs and polled the staff overview
and run results. Each job used two five-second scenarios. The test permits 60 seconds
for compiler startup on VFS. Timing assertions and production timeouts are unchanged.
RSS and CPU sample the worker process tree and exclude separately managed containers.
HTTP p95 includes submission and polling. Queue time measures enqueue to worker start.

| Pool | Passed | HTTP requests | p95 | Mean / max queue wait | Runs/min | Peak / final RSS | Sampled CPU |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 5/5 | 342 | 540 ms | 85.1 / 160.1 s | 1.52 | 314.4 / 313.6 MiB | 9.28 s |
| 2 | 10/10 | 726 | 180 ms | 98.2 / 194.2 s | 2.46 | 505.1 / 436.6 MiB | 15.89 s |

Both bursts drained with one attempt and one completion per run. Neither left an outstanding
message or a sandbox container. Both reported zero HTTP failures. A first
two-worker attempt overlapped image unpacking and integration tests and missed a motor
timing assertion. The table records the separate rerun. The two-worker profile doubles
the job count, so queue times and p95 are descriptive rather than a controlled speed
comparison. Keep the laptop default at one worker. These short bursts cannot
establish long-term memory stability, paid agent throughput or safe beta capacity.

## Verification record

- All 32 unpaid run integration cases passed across the original run and targeted
  retries. The first attempt hit timing limits and exhausted disk while other Docker
  operations were running. Retries used the VFS test overrides below. The paid live
  generation case stayed disabled. No timing assertions were relaxed.
- The worker-loss check also passed after being strengthened to require acknowledgement
  of the abandoned delivery on an idle stream, before submitting another job. The lost
  job kept one attempt, its containers were removed and the next job passed.
- The full Python run passed 2,082 cases. Two simulator driver checks each reported
  one late step during concurrent worker testing. All 27 driver tests passed in isolation
  with the same assertions. Both skipped firmware tests passed separately with the
  Debian AVR compiler, Arduino core and AVR libc unpacked in a temporary directory.
- Eight Chromium recovery tests passed. Alembic reported no schema drift at 0018.

To reproduce on slow VFS storage, run the integration suite separately from builds,
image downloads and the load profiles. These overrides apply only to this test invocation.

```sh
AIPLC_TEST_SANDBOX_START_SECONDS=90 AIPLC_DEV_CONTAINER_TIMEOUT_SECONDS=90 \
  AIPLC_COMPILE_TIMEOUT_SECONDS=60 make integration-runs
```
