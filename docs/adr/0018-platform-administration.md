# ADR-0018: Give the Zoralogic team a platform administration console, built as its own module and phase

- **Status:** Accepted (2026-12-18)
- **Date:** 2026-12-18
- **Deciders:** Ojutalayo Haneef Abiola
- **Related:** [ADR-0010](0010-product-grade-baseline.md) (product-grade baseline, cost control),
  [ADR-0013](0013-own-authentication-service.md) (own authentication),
  [ADR-0017](0017-modular-monolith-backend.md) (modular monolith; this ADR adds two rules to it)

## Context

Zoralogic is a product that outside users will sign up to (ADR-0010). Running it needs a way for
the people who operate it (the Zoralogic team, called **platform staff** below) to see what is
happening across every organisation and to act: suspend an abusive account, end sessions after a
suspected compromise, stop AI spending when the budget runs out, help a user who has lost their
authenticator, and answer "is the service healthy?".

There are two different kinds of "admin", and they must not be confused:

| | Organisation admin | Platform staff |
| --- | --- | --- |
| Who | A customer, inside their own organisation | The Zoralogic team |
| Sees | Their organisation only | Every organisation (metadata) |
| Defined by | `organizations.v1` §2 (owner, admin, member), B3 | This ADR |
| Granted by | Another owner or admin, through the API | A person with shell access to the server, never through the API |

What the repository has today (checked 18 Dec on `main` and `feature/f3-auth-projects-workspace`):

- **Organisation roles only.** Nothing in the data model marks anyone as platform staff, and no
  route works across organisations. The tenancy rule answers `404` for anything outside the
  caller's organisations (`api-conventions.md` §5).
- **A thin plan in B12/F12.** `admin.v1` with three endpoints (usage overview, adjust a user's
  limits, invite beta testers), one `/admin` screen, and "Admin role" as the whole security
  work. B12 is the last phase, worked "May onward", and B12/F12 is item 4 on the cut list
  (index §11), so the console can be dropped entirely.
- **Three ASVS 5.0 items deferred to "operator tooling"** in B3's checklist:
  - V7.4.2 (L1): end every session when an account is disabled or deleted. Accounts cannot be
    disabled yet.
  - V7.4.5 (L2): administrators can end the sessions of one user or of all users.
  - V6.4.4 (L2): when an MFA factor is lost, recovery uses identity proofing at the level of the
    original enrolment. Recovery codes cover a lost authenticator; nothing covers losing both.
- **Limits and spend are scattered.** B4 plans `usage_counters` and a `QuotaService` (in
  `runs`), B5 plans `usage_ledger` and a `BudgetGuard` (in `agent`), and B12 plans to create the
  `usage` module afterwards. Limits that live in two modules and are read from settings cannot be
  changed by an operator at run time.

Forces:

- **A staff account is the most valuable account in the system.** Whoever holds one can read
  every tenant's metadata and suspend anyone. Its compromise is a breach of every customer.
  ASVS 5.0 V8.4.2 (L3) asks for layered security on administrative interfaces and says network
  location alone is never enough.
- **Customers' programs and specifications are their intellectual property**, and process
  descriptions can reveal how their plant works. Data-protection law (Nigeria's NDPA 2023; the
  GDPR for testers in the EU) expects staff access to personal data to be limited to what is
  needed and to be recorded.
- **The verification guarantees (index §5) must hold against staff as well as users.** No staff
  action may turn a run into `passed`, edit a report, remove a safety rule or approve a
  deployment.
- **ADR-0017's boundaries.** Each table has one owning module (rule 5); a console that reads
  every table directly would break that on day one.
- **One developer.** The design has to be small enough to build in one phase pair.

## Options considered

1. **Keep the B12 plan.** Rejected: too thin to operate a product (no suspension, no session
   control, no global stop on spending, no audit view), cuttable, and mixed into the busiest
   phase. It also leaves the three ASVS items without an owner.
2. **A database console or an admin generator** (SQL access, SQLAdmin, Retool or Appsmith on the
   tables). Fast to start. Rejected: it bypasses the module services, the audit log, step-up and
   the rules that keep the verification guarantees; a hosted builder gives a third party a
   connection to every tenant's data; direct database writes in production are the riskiest
   path there is.
3. **A separate admin application and API** on its own origin. Strongest isolation (a cross-site
   scripting bug in the product cannot reach it). Rejected for Version 1: a second deployment
   and sign-in for one developer. Kept as the path if the risk grows (see Consequences).
4. **An `is_superuser` flag on `users`.** Rejected: one all-powerful bit that any code path
   updating `users` could set, with no least privilege and nothing to show who granted it.
5. **Impersonation** ("sign in as this user" for support). Rejected for Version 1: actions would
   be attributed to the customer, it hands staff full access to customer content, and ASVS 5.0
   V8.3.3 asks that access follow the original subject's permissions.
6. **A dedicated `admin` module, platform staff roles granted only from the server's command
   line, MFA-bound admin sessions, read access to other modules through declared `platform`
   interfaces, an audit event for every staff action, and a console in the existing web app.**
   Built as its own phase pair before the beta.

## Decision

Option 6.

### 1. Platform staff and roles

- A `platform_staff` table, owned by the new `admin` module: `user_id` (unique, foreign key to
  `users`, `ON DELETE CASCADE`), `role`, `granted_at`, `granted_by` (the operating-system user
  who ran the command). A staff member is an ordinary user account with a row here.
- Two roles, least privilege first:

| Capability | `support` | `administrator` |
| --- | --- | --- |
| Overview, users, organisations, runs, usage, deployments and audit log (metadata only, §4) | yes | yes |
| Resend a verification email; send the standard password-reset email | yes | yes |
| End all sessions of one user | yes | yes |
| Suspend or reactivate a user or an organisation | no | yes |
| Change a user's or an organisation's limits | no | yes |
| Start a support-led MFA reset (§6) | no | yes |
| Cancel a queued or running run | no | yes |
| Set the global AI budget; pause or resume AI calls; pause or resume new runs | no | yes |
| End every session on the platform | no | yes |
| Registration mode and beta invitations | no | yes |
| Grant or revoke platform roles | **no** (command line only) | **no** (command line only) |
| Act on another staff account, or on their own | no | no |
| Read program source, specifications, prompts, agent logs or traces | no | no |
| Sign in as a user, approve a program, deploy, or change a run's outcome or report | no | no |

- **Granted and revoked only from the command line** on a machine with the production
  environment: `aiplc-admin grant-role <email> <role>`, `revoke-role`, `list-staff`. No API
  endpoint can create, change or remove a platform role, so no web bug escalates a customer to
  staff. Shell access to the server already implies full control, so this adds no new trust.
- **A role is granted only to an account with a verified email and TOTP enabled.** If a staff
  member later turns MFA off, the role stays but the console refuses them until it is on again.
- Staff actions never target staff accounts (their own included). A staff account is suspended
  or demoted from the command line, so a compromised staff session cannot lock out the others.
- Every grant and revoke writes an audit event (`admin.role.granted`, `admin.role.revoked`) and
  emails every administrator.

### 2. Access to the console

All staff routes live under `/v1/admin/*` and form the `admin.v1` contract
(`docs/specs/admin.md`, written at the start of B13 before code). Every request passes four
checks, in this order:

1. **A valid session** (as everywhere). Otherwise `401 unauthorized`.
2. **A platform role.** A signed-in user without one gets `404 not_found`, the same answer as a
   route that does not exist, so the console's existence is not confirmed to customers.
3. **An MFA-verified session.** The session must have completed a TOTP or recovery-code check
   (at sign-in or by step-up) within the last 30 minutes. Otherwise a `403` asking for the code.
   This needs a new `mfa_verified_at` on `user_sessions`: today a session created before MFA was
   turned on still works and never saw a code.
4. **The role's permission** for that action (table above), and for every action that changes
   state, a TOTP step-up within the last 10 minutes and a written **reason** (required, stored in
   the audit event). Platform-wide actions (end every session, pause AI, pause runs) also need
   the action's name typed to confirm, as B9's deployment approval does.

Admin routes are rate-limited per staff user. An optional `AIPLC_ADMIN_ALLOWED_NETWORKS` (CIDR
list, empty by default) adds a network check on top of the four, never instead of them
(ASVS 5.0 V8.4.2).

`GET /v1/me` gains `platform_role` (null for customers) so the web app can show the console's
link. The server decides access on every request; the field is only for display.

### 3. The `admin` module and the `platform` interfaces (additions to ADR-0017)

- **Rule 12.** `aiplc_core.modules.admin` is the last module in the dependency order. It may use
  any module's public interface and owns only `platform_staff`. It never reads or writes another
  module's tables (ADR-0017 rule 5 still applies).
- **Rule 13.** A module that has data the console needs adds a second, declared public file,
  `platform.py`: read functions across every organisation, and the staff actions on its own data
  (for example `identity.platform.suspend_user`, `organizations.platform.list_organizations`).
  These functions take a `StaffActor` (staff user id, role, reason, request metadata), check the
  role, and write the audit event in the caller's unit of work. **Only `modules.admin` may import
  any `modules.*.platform`**, enforced by a new import-linter contract; every other module keeps
  using the tenant-scoped `__init__` interface. Cross-tenant code is therefore visible in one
  file per module and cannot be called by product code by accident.
- **The `usage` module moves to B4.** It owns limits, counters and spend: `usage_counters` and
  `usage_limits` (defaults from settings, overrides per user and per organisation, read at check
  time) from B4; `usage_ledger`, the global budget and the AI pause switch from B5. `runs` and
  `agent` call it; it depends only on `audit` and the kernel. Staff change limits through it,
  with no deploy and no settings edit.
- **Runtime switches belong to the module that enforces them**, with their change audited:
  pause AI calls and the global monthly budget (`usage`, checked by the budget guard before every
  model call), pause new runs (`runs`, checked at run creation; running runs finish), and
  registration mode `open | invitation | closed` with beta invitations (`identity`, checked at
  registration). A switch takes effect within 30 seconds on every process.

### 4. What staff can see

**Metadata, never content.** Staff see who and how much, not what:

| Area | Visible to staff | Never visible |
| --- | --- | --- |
| Users | id, email, display name, created, verified, MFA on, last activity, suspended (and why), memberships and roles, session count and their IP addresses and user agents, limits, usage | Password hashes, TOTP secrets, recovery codes, session tokens |
| Organisations | name, personal or team, created, members and roles, project count, run counts by status, spend, deployments by status, suspended (and why) | Project descriptions |
| Runs | id, organisation, project id, mode, status, timings, failing assertion ids, worker, provenance versions, cost | Program source, I/O specification, prompts, model replies, agent log, traces |
| Platform | queue depth, oldest queued job, worker and sandbox health, error counts, spend against budget | |

Every staff view of a single user or organisation, and every search, writes an `admin.viewed`
audit event (searched text included). Lists and the overview do not. When a customer needs help
with a program, they share an export or report themselves; consented, time-limited support
access to one project is a Candidate (see Consequences).

### 5. Audit and transparency

- Every staff action that changes state writes one `admin.<area>.<action>` event in the same
  transaction, with the staff user as actor, the affected user or organisation as subject, and
  the reason. A parametrised test fails if any admin write route does not.
- `audit_events` stays append-only (trigger from B3); staff can read it but no API edits it.
- The affected user is emailed when they are suspended or reactivated, when an MFA reset starts
  or completes, and when all their sessions are ended. Limit changes appear on their usage page.
- B12's privacy notice states that platform staff can see account metadata for support,
  security and billing, and that every staff access is recorded.

### 6. Account actions

- **Suspend a user** (`users.suspended_at`, `suspension_reason`, owned by `identity`): every
  session is revoked in the same transaction (closes V7.4.2 for disabling), sign-in with the
  correct password answers `403 account_suspended`, and password reset emails are not sent.
  Their organisations, projects and memberships are untouched. Reactivation clears the fields.
- **Suspend an organisation** (`organizations.suspended_at`, `suspension_reason`): members can
  still sign in and read; anything that starts work in it (runs, agent calls, deployments,
  invitations) answers `403 organization_suspended`; queued runs are cancelled. Intended for
  abuse and unpaid cost, not routine use.
- **End sessions** of one user (`support`) or of every user except the acting staff session
  (`administrator`, typed confirmation): closes V7.4.5.
- **Support-led MFA reset** (closes V6.4.4). Enrolment proved control of the email address and
  knowledge of the password, so recovery proves both again: the administrator starts a request;
  the user receives a single-use link (24 hours) at the account's address; after following it
  they sign in with their password; the reset then **waits 24 hours** while a notice with a
  cancel link goes to the same address; then TOTP and recovery codes are removed, every session
  is revoked and a final notice is sent. Staff never see or set a password, a secret or a code
  (as ASVS 5.0 V6.4.6, L3, asks for passwords).
- **No hard deletion by staff in B13.** Account deletion is B12's workflow (soft then hard
  delete); B12 adds a staff entry point to the same workflow, with a reason, when it builds it.

### 7. Where it is built

- **New phase pair B13/F13 "Platform Administration"**, worked **after F11 and before B12**, so
  B12's security review, load test and hosting cover it. Phase IDs are permanent, so it takes the
  next unused number.
- B12/F12 keep hosting, observability, backups, privacy (export, deletion, terms), deliverability,
  retention, the security review and the load test. Their admin endpoints and screen move to
  B13/F13.
- **Cut list rule:** B13/F13 go only if the hosted beta (item 4) is cut. While a hosted beta is in
  scope, B13's beta minimum is never cut: suspend and reactivate, end sessions (one user and
  everyone), pause AI and pause runs, the overview, and the audit view.
- The console is part of the existing web app under `/admin`, in its own code-split route group,
  with a persistent "Admin console" banner so staff always know which side they are on. Staff
  use the same account for both sides.

## Consequences

- **Easier:** the team can operate a public product: see its state, stop spending, stop abuse,
  help locked-out users, and show a reviewer who did what. Three deferred ASVS items get an owner
  and a phase. Limits become data, not settings, from B4 on.
- **Harder:** one more phase pair (about two weeks) before the beta; B4 creates a `usage` module
  as well as `runs`; every module that holds data staff need adds a `platform.py`, reviewed with
  extra care because it is the only cross-tenant code; staff must keep TOTP on.
- **Schema additions** (each in its owning module, in B13 unless stated): `platform_staff`
  (admin); `users.suspended_at`, `users.suspension_reason`, `user_sessions.mfa_verified_at`,
  `mfa_reset_requests`, registration mode and `beta_invitations` (identity);
  `organizations.suspended_at`, `organizations.suspension_reason` (organizations); the run intake
  switch (runs); `usage_counters`, `usage_limits` (usage, B4) and `usage_ledger`, the budget and
  the AI switch (usage, B5).
- **ASVS 5.0:** V7.4.2 (disable) and V7.4.5 met in B13; V6.4.4 met in B13; V7.4.2 (delete) in
  B12; V8.4.2 (L3) partly met (MFA-bound sessions, step-up, reasons, audit, optional network
  check; no device posture), recorded in B13's checklist. V16.4.3 (logs to a separate system)
  stays B12.
- **B4 and B5 change:** accepted before B4 started, so B4 creates the `usage` module beside
  `runs`, and B5 puts the ledger, the budget and the AI switch there.
- **Candidates** (recorded in B13 and F13): consented, time-limited support access to one
  project; the console on a separate origin (option 3) if the customer base or a security review
  calls for it; two-person approval for platform-wide actions; a maintenance banner shown to all
  users; organisation owners seeing staff actions on their organisation in their own audit view;
  alerts on unusual staff activity (B12 observability); CSV export of admin lists.
- **We would know this was wrong** if staff routinely need customer content to help users
  (design the consented access), if `platform.py` files start to be imported outside `admin`
  through exceptions to the contract, or if a security review finds the shared origin too risky
  (move to option 3).
