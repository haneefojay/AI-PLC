# `auth.v1`: accounts, sessions, verification, reset and MFA

- **Version:** 1 · **Status:** Accepted (2026-12-17) · **Phase:** B3
- **Decision:** [ADR-0013](../adr/0013-own-authentication-service.md) (own authentication service)
- **Related:** [session policy](session-policy.md) · [`organizations.v1`](organizations.md) ·
  [`projects.v1`](projects.md) · [API conventions](api-conventions.md)
- **Source of truth for shapes:** `apps/api/openapi.json` (tag `auth` and `me`).
- **Target:** OWASP ASVS 5.0 level 2 for authentication (V6), session management (V7) and
  authorisation (V8). The checklist is in B3's implementation notes.

## 1. Principles

- The API owns identity. The web app never sees passwords after submitting the form, never sees
  hashes or session tokens, and holds no auth logic beyond redirecting on `401`.
- The API is reached on the web app's origin: Next.js rewrites `/api/*` to the API, so
  `/api/v1/auth/sign-in` in the browser is `POST /v1/auth/sign-in` here. Cookies are
  first-party; authentication needs no CORS.
- Every security primitive comes from a maintained library: Argon2id (pwdlib over
  argon2-cffi), `secrets` for tokens, pyotp for TOTP, `cryptography` AES-GCM for secrets at rest.
- No response reveals whether an email address has an account (§6).

## 2. Cookies

| Cookie | Name (production) | Name (development, test) | Lifetime | Holds |
| --- | --- | --- | --- | --- |
| Session | `__Host-zl_session` | `zl_session` | `Max-Age` = remaining absolute lifetime | Opaque session token |
| MFA challenge | `__Host-zl_mfa` | `zl_mfa` | 5 minutes | Opaque challenge token (password accepted, TOTP pending) |

Attributes on both: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, no `Domain`. `Secure` can be
turned off only outside production (`AIPLC_SESSION_COOKIE_SECURE=false`) for browsers that refuse
`Secure` cookies on `http://localhost`. Tokens are 32 random bytes from `secrets.token_urlsafe`;
the database stores only their SHA-256 hash. Timeouts, rotation and revocation are in the
[session policy](session-policy.md).

## 3. Cross-site request forgery

1. `SameSite=Lax` keeps the session cookie off cross-site `POST`, `PUT`, `PATCH` and `DELETE`.
2. **Origin check.** Every request with one of those methods, signed in or not, must carry an
   `Origin` header whose value is in `AIPLC_TRUSTED_ORIGINS`. If `Origin` is absent, the origin of
   `Referer` is used. If neither is present or the origin is not trusted, the API answers
   `403 forbidden` ("This request did not come from a trusted origin.") before any handler runs.
   This also blocks login CSRF on sign-in and registration.
3. `GET`, `HEAD` and `OPTIONS` never change state.

## 4. Passwords

Rules follow NIST SP 800-63B §3.1.1:

| Rule | Value |
| --- | --- |
| Normalisation | Unicode NFKC before length checks and hashing |
| Length | at least 8 and at most 128 characters (NIST asks for at least 64 allowed) |
| Composition rules | none (no required digits, symbols or case) |
| Blocklist | rejected if, ignoring case, it is in the bundled list of 100 000 common passwords, or equals the email address, its local part or "zoralogic" |
| Breach check | local list only; no external call |
| Hashing | Argon2id, memory 19 MiB, 2 iterations, 1 lane (OWASP Password Storage Cheat Sheet); hashes made with older parameters are rehashed at the next successful sign-in |
| Paste and managers | allowed (no client-side restrictions) |

A password that breaks a rule returns `422 validation_error` with one `details` entry, never
echoing the password:

```json
{ "location": ["body", "password"], "type": "password_too_common", "message": "This password is too common. Choose another." }
```

`type` is one of `password_too_short`, `password_too_long`, `password_too_common`.

## 5. Tokens sent by email

| Purpose | Lifetime | Link (on the web app) | Notes |
| --- | --- | --- | --- |
| Email verification | 24 hours | `/verify-email#token=…` | Issuing a new one revokes older unused ones |
| Password reset | 30 minutes | `/reset-password#token=…` | Issuing a new one revokes older unused ones |
| Invitation | 7 days | `/invitations/accept#token=…` | See [`organizations.v1`](organizations.md) |

Tokens are single-use, 32 random bytes, stored as SHA-256 hashes. They travel in the URL
fragment, so they never reach server logs or `Referer` headers; the web page posts them to the
API. An unknown, expired or used token always gives the same `400 invalid_token` ("This link is
invalid or has expired."), whichever the reason.

Emails are sent by the worker through the job queue
([ADR-0015](../adr/0015-taskiq-redis-streams-queue.md)), after the database transaction commits.
The message payload is sealed with AES-GCM under `AIPLC_SECRETS_KEY`, so tokens are not readable
in Redis. Every email has a send key; a redelivered message is never sent twice.

## 6. No account enumeration

- `POST /v1/auth/register` and `POST /v1/auth/password-reset` answer `202` with the same body
  whether or not the address has an account. An existing account receives an email instead
  ("someone tried to register with this address" or the reset link); an unknown address
  receives nothing from the reset request.
- `POST /v1/auth/sign-in` answers `401 invalid_credentials` ("Email or password is incorrect.")
  for an unknown address and for a wrong password. For an unknown address the password is
  checked against a dummy Argon2id hash, so the timing is comparable.
- Rate limits keyed by email address apply to every address, existing or not (§9).

## 7. Endpoints

All bodies are JSON. Signed-in endpoints answer `401 unauthorized` without a valid session.

### 7.1 Registration and verification

| Method and path | Session | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /v1/auth/register` | no | `email`, `password`, `display_name` (1–80 characters) | `202 {"status": "accepted"}` | 422, 429 |
| `POST /v1/auth/email-verification` | no | `token` | `204` | `400 invalid_token`, 429 |
| `POST /v1/auth/email-verification/resend` | yes | none | `202 {"status": "accepted"}` (also when already verified) | 429 |

Registration of a new address creates the user, a personal organisation named after the user
(role `owner`) and a verification email, in one transaction. It does not sign the user in. A user
may sign in before verifying; actions that need a verified address (starting runs from B4,
sending invitations) answer `403 email_not_verified`.

### 7.2 Sign-in and sign-out

| Method and path | Session | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /v1/auth/sign-in` | no | `email`, `password` | `200 {"status": "signed_in"}` and session cookie, or `200 {"status": "mfa_required"}` and MFA challenge cookie | `401 invalid_credentials`, 429 |
| `POST /v1/auth/sign-in/mfa` | MFA cookie | `code`: a 6-digit TOTP code or a recovery code | `200 {"status": "signed_in"}` and session cookie | `401 invalid_credentials` (wrong code, or challenge missing or expired), 429 |
| `POST /v1/auth/sign-out` | optional | none | `204`, session revoked and cookie cleared | none |

A sign-in always issues a new session token (any session cookie the browser sent is revoked).
A challenge allows five wrong codes, then it is revoked and the user signs in again.

### 7.3 Password

| Method and path | Session | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /v1/auth/password-reset` | no | `email` | `202 {"status": "accepted"}` | 422, 429 |
| `POST /v1/auth/password-reset/confirm` | no | `token`, `new_password` | `204` | `400 invalid_token`, 422, 429 |
| `POST /v1/auth/password` | yes | `current_password`, `new_password` | `204`, current session rotated | `401 invalid_credentials`, 422, 429 |

A completed reset revokes **every** session of the user, marks the email address verified (the
link proved control of it) and sends a "your password was changed" notice. It does not sign the
user in. A password change revokes every **other** session, rotates the current one, counts as a
recent authentication and sends the same notice.

### 7.4 Recent authentication (step-up)

| Method and path | Session | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /v1/auth/reauthenticate` | yes | exactly one of `password` or `code` (TOTP, or a recovery code from B9; only when MFA is on) | `204`, session rotated | `401 invalid_credentials`, 422, 429 |

Actions marked **step-up** below need a password or TOTP entry within the last 10 minutes on this session. Otherwise they answer
`403 reauthentication_required` ("Confirm your password to continue."). The client asks for the
password, calls `reauthenticate` and repeats the action.

**Second factor (added in B9).** Some actions need the second factor itself: approving a deployment
([`deploy.v1`](deploy-protocol.md) §4), and turning two-step verification off or getting new recovery codes, because
a password alone could otherwise replace the factor. They need a TOTP or recovery code entered on this session within
the last 10 minutes, at sign-in, in `reauthenticate` or when two-step verification was turned on. A password never
counts. Otherwise they answer `403 mfa_required`, or `403 mfa_setup_required` when the account has no two-step
verification, so the client can explain why, link to its setup and come back.

The session stores the time and the method (`sessions.mfa_verified_at`, `sessions.mfa_method`: `totp` or
`recovery_code`), and the audit event of the action names the method. Turning two-step verification off clears both on
every session of the user. B13 uses the same proof for platform administration (ADR-0018).

### 7.5 Sessions

| Method and path | Session | Success | Errors |
| --- | --- | --- | --- |
| `GET /v1/auth/sessions` | yes | `200 {"items": [Session]}`: active sessions, newest first, at most 100 | none |
| `DELETE /v1/auth/sessions/{session_id}` | yes; step-up unless it is the current session | `204`; revoking the current session also clears its cookie | `404 not_found` (not this user's), `403 reauthentication_required` |
| `POST /v1/auth/sessions/revoke-others` | step-up | `204` | `403 reauthentication_required` |

Ending another session needs step-up (ASVS 5.0 V7.5.2), so a stolen session cannot sign its owner
out everywhere; ending the current one is the same as signing out and does not.

`Session`: `id`, `created_at`, `last_seen_at`, `idle_expires_at`, `absolute_expires_at`,
`ip_address`, `user_agent` (truncated to 256 characters), `current` (boolean).

### 7.6 Multi-factor authentication (TOTP)

| Method and path | Session | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /v1/auth/mfa` | yes | none | `200 {"totp_enabled": bool, "recovery_codes_remaining": int}` | none |
| `POST /v1/auth/mfa/totp/setup` | step-up | none | `200 {"secret": "BASE32…", "otpauth_uri": "otpauth://totp/Zoralogic:…"}` | `409 conflict` (already enabled) |
| `POST /v1/auth/mfa/totp/confirm` | step-up | `code` | `200 {"recovery_codes": ["xxxx-xxxx-xxxx", … 10]}`, session rotated | `401 invalid_credentials`, `409 conflict` (no setup pending) |
| `DELETE /v1/auth/mfa/totp` | second factor | none | `204`, session rotated | `409 conflict` (not enabled) |
| `POST /v1/auth/mfa/recovery-codes` | second factor | none | `200 {"recovery_codes": [...]}`, older codes revoked | `409 conflict` (not enabled) |

TOTP: RFC 6238, SHA-1, 6 digits, 30-second step, one step of clock drift accepted either way. A
code is accepted at most once (the last used step is stored). The secret is encrypted at rest
with AES-GCM under `AIPLC_SECRETS_KEY`. Recovery codes are 12 random base32 characters (about 60 bits),
shown once, stored as salted Argon2id hashes like passwords (ASVS 6.5.2), single-use. MFA is optional in B3; the data model allows making it mandatory for a
role later.

**Why MFA is optional (ASVS 5.0 V6.3.3).** Level 2 asks for MFA on every account, or a documented
rationale with mitigating controls. B3 keeps it optional by the developer's decision (17 Dec): the
first users are students and engineers trying the product, and nothing in B3 touches hardware.
The mitigations are the breached and common password list (§4), per-account and per-IP backoff
(§9), no account enumeration (§6), short sessions with rotation ([session policy](session-policy.md)),
step-up before security changes, and a person on site for any deployment (ADR-0009).

**Closed for deployment approval only (B9, 23 Dec).** Approving a deployment always needs the second factor
([ADR-0021](../adr/0021-deploy-on-site-with-a-fail-safe-board.md), [`deploy.v1`](deploy-protocol.md) §4). It stays
optional for everything else.

**The second factor needs no internet.** TOTP depends only on the clocks of the server and the phone. More than 30 s
of difference makes correct codes fail, so the site check shows the server's clock.

### 7.7 Current user (`me`)

| Method and path | Session | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /v1/me` | yes | none | `200 Me` | none |
| `PATCH /v1/me` | yes | `display_name` | `200 Me` | 422 |
| `PUT /v1/me/active-organization` | yes | `organization_id` | `200 Me`, session rotated | `404 not_found` (not a member) |

`Me`: `user` (`id`, `email`, `display_name`, `email_verified`, `mfa_enabled`, `created_at`),
`active_organization_id`, `memberships` (each `organization` {`id`, `name`, `personal`} and
`role`), `recent_auth_expires_at` (when step-up lapses, or null), `recent_mfa_expires_at` (when the proof of the
second factor lapses, or null; added in B9), `platform_role` and two nullable UTC
timestamps for the current staff session. `admin_read_expires_at` expires 30 minutes
after TOTP or recovery proof. `admin_write_expires_at` expires ten minutes after TOTP
and is null after recovery proof. Expired or absent proofs, disabled MFA and non-staff
accounts return null for the corresponding deadlines. These are display hints only.
All three endpoints returning `Me` use the same rules.

## 8. Error codes added by this contract

| HTTP | `code` | When |
| --- | --- | --- |
| 401 | `invalid_credentials` | Wrong email, password or code; missing or expired MFA challenge |
| 403 | `email_not_verified` | The action needs a verified email address |
| 403 | `reauthentication_required` | The action needs a step-up within the last 10 minutes |
| 403 | `mfa_required` | The action needs a TOTP or recovery code entered on this session within the last 10 minutes (added in B9) |
| 403 | `mfa_setup_required` | The same, but the account has no two-step verification yet (added in B9) |
| 400 | `invalid_token` | An email token is unknown, expired or already used |

`401 unauthorized` (no or invalid session) and `403 forbidden` (untrusted origin, or a role that
may not do this inside an organisation the user belongs to) keep their meaning.

## 9. Rate limits

Held in Redis, shared by every API process. A limited request answers `429 rate_limited` with a
`Retry-After` header. No limit locks an account permanently; every block expires.

| Action | Key | Limit |
| --- | --- | --- |
| Sign-in, failed attempts | email address (existing or not) | progressive backoff: after 5 failures in 24 hours, a block of 30 s that doubles with each further failure, capped at 15 minutes; a success clears it |
| Sign-in, all attempts | client IP | 30 per 10 minutes |
| MFA code, failed attempts | user | the same progressive backoff as sign-in |
| Re-authentication, failed attempts | user | the same progressive backoff as sign-in |
| Registration | client IP · email address | 10 per hour · 3 per hour |
| Password reset request | client IP · email address | 10 per hour · 3 per hour |
| Verification email resend | user | 3 per hour |
| Token submission (verify, reset confirm, invitation accept) | client IP | 30 per 10 minutes |
| Compile (`toolchain.v1`) | user | `AIPLC_COMPILE_RATE_LIMIT` per `AIPLC_COMPILE_RATE_WINDOW_SECONDS` |

The client IP is the TCP peer, or the right-most address in `X-Forwarded-For` that is not one of
`AIPLC_TRUSTED_PROXIES` when the peer is a trusted proxy (the Next.js server).

## 10. Audit events

Written to the `audit_events` table in the same transaction as the change. Each has `id`,
`occurred_at`, `event_type`, `actor_user_id` (null when unknown), `organization_id` (when the
event belongs to one), `subject_user_id` (for membership changes), `ip_address`, `user_agent` and
a small `metadata` object that never holds secrets, tokens or passwords.

`auth.registered` · `auth.sign_in.succeeded` · `auth.sign_in.failed` (metadata `reason`:
`invalid_credentials`, `mfa_failed`) · `auth.signed_out` · `auth.password.changed` ·
`auth.password.reset_requested` · `auth.password.reset_completed` · `auth.email.verified` ·
`auth.reauthenticated` · `auth.mfa.enabled` · `auth.mfa.disabled` ·
`auth.mfa.recovery_codes_regenerated` · `auth.mfa.recovery_code_used` · `auth.session.revoked` ·
`org.created` · `org.renamed` · `org.member.role_changed` · `org.member.removed` · `org.member.left` ·
`org.invitation.created` · `org.invitation.revoked` · `org.invitation.accepted`.

A failed sign-in for an unknown address is recorded without a user id or the address. Logs carry
ids only, never email addresses or names.

## 11. Configuration

| Setting | Default | Meaning |
| --- | --- | --- |
| `AIPLC_SESSION_IDLE_TIMEOUT_SECONDS` | 86400 (24 h) | See the session policy |
| `AIPLC_SESSION_ABSOLUTE_LIFETIME_SECONDS` | 1209600 (14 days) | See the session policy |
| `AIPLC_SESSION_COOKIE_SECURE` | true | Must be true in production |
| `AIPLC_TRUSTED_ORIGINS` | `["http://localhost:3000"]` | Origins allowed to send state-changing requests |
| `AIPLC_TRUSTED_PROXIES` | `["127.0.0.1", "::1"]` | Peers whose `X-Forwarded-For` is believed |
| `AIPLC_WEB_BASE_URL` | `http://localhost:3000` | Base of links in emails |
| `AIPLC_SECRETS_KEY` | none (required in production) | 32 random bytes, base64url: encrypts TOTP secrets and queued email payloads |
| `AIPLC_SMTP_*`, `AIPLC_MAIL_FROM` | Mailpit on localhost | Outgoing mail |

The temporary `AIPLC_TOOLCHAIN_ALLOW_ANONYMOUS` development flag was removed in F3.

## 12. The web app's side (F3)

The web app holds no token and no auth logic beyond these rules
([design spec §12](../design/spec.md#12-f3-in-detail-accounts-organisations-and-projects)).

### 12.1 Protected routes

Protected pages (`/admin`, `/projects`, `/settings`, `/playground` and everything below them) redirect to
`/sign-in?next=<path>` before rendering when the browser has no session cookie (development
`zl_session` or production `__Host-zl_session`). This is only a convenience: the API decides. Any
API call that answers `401 unauthorized` clears the client state (§12.2) and sends the user to
`/sign-in?next=<path>`. `next` is honoured only when it is a path on the same origin starting with a
single `/`; anything else goes to `/projects`, so the parameter cannot be used as an open redirect.

### 12.2 What sign-out clears

Sign-out calls `POST /v1/auth/sign-out` and then, whatever the answer (also when the call fails or
the network is down), clears the client state and goes to `/sign-in`. The same clearing runs when
any call answers `401`, and in every other open tab of the app, told through a `BroadcastChannel`.

| Cleared | Kept |
| --- | --- |
| The TanStack Query cache (every server response held in memory) | The theme choice (`zoralogic-theme`) |
| The playground's documents and scratch drafts (`zoralogic-playground`, user content) | UI flags with no user content (`zoralogic-compile-when-paused`) |
| A pending invitation token in `sessionStorage` | The Autosave choice (`zoralogic-autosave`, no user content) |
| The workspace's local recovery copies of program drafts (IndexedDB `zoralogic-drafts`, user content; F4) | |

If the playground has unsaved scratch work, the app asks before signing out. If a workspace draft
exists only in this browser (Autosave off, or not yet saved to the server), the app asks too:
"Sign out and discard changes that are only in this browser?", Cancel focused first.

**Session expiry keeps recovery copies (F4).** When a call answers `401` because the session
expired or was revoked (not a sign-out), the TanStack Query cache, playground drafts and the
invitation token are cleared as above, but the workspace's local draft copies are **kept**, each
tagged with its user id and project id. After the next sign-in, the workspace offers a copy back
only to the same user ("Changes from your last session were not saved. Restore them?") and never
shows it to anyone else. Copies older than 7 days are deleted when the app starts. Server drafts
([`runs.v1`](runs.md) §1a) are unaffected by either path: they belong to the account.

A test checks that, after sign-out, `localStorage` holds only the kept keys and IndexedDB holds no
draft copy. Another open tab that hears the sign-out over the `BroadcastChannel` clears the same
way (it does not ask again: the tab that signed out asked).

**No `Clear-Site-Data`.** The header clears whole storage types (it would take the theme with the
drafts), and every API response already carries `Cache-Control: no-store`, so the HTTP cache holds
nothing authenticated (ASVS 5.0 V14.3.1 is met by the client clearing above).

### 12.3 Security headers on the web origin

The Next.js server sends these on every page and asset it serves (ASVS 5.0 V3.4.3 to V3.4.6):

| Header | Value |
| --- | --- |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'` (`'unsafe-eval'` is added to `script-src` only in `next dev`) |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |

This is a global allowlist policy, which ASVS 5.0 level 2 accepts. `'unsafe-inline'` scripts are
needed by Next.js's inline bootstrap and the theme script while pages are statically rendered; a
per-response nonce policy (level 3) is a B12 Candidate. HSTS belongs to the TLS edge (B12).

Next.js `headers()` does not reach responses proxied by the `/api` rewrite: those keep the API's
own headers. The API therefore sends its own on every response (`ResponseHeadersMiddleware`):
`Cache-Control: no-store` (unless a route sets its own), `X-Content-Type-Options: nosniff`, and,
on every response that is not HTML, `Content-Security-Policy: default-src 'none';
frame-ancestors 'none'`. The development-only `/docs` page is HTML and keeps its scripts.


## 13. Platform controls (B13)

Me includes platform_role (support, administrator or null). A suspended account loses
all sessions and challenges, receives no reset mail and gets 403 account_suspended
after a correct password. Registration accepts optional beta_token from /sign-up#token=…
under the standard 7-day invitation rules. In invitation mode require that token and
matching email, atomically consume it and still verify the address normally. Invalid
tokens give 400 invalid_token. Closed registration gives 403 registration_closed.
Neither error depends on account existence.

An administrator may start recovery for a customer with MFA. POST /v1/auth/mfa-reset/confirm
with token from /mfa-reset#token=… (single use, 24 hours) and password starts a 24-hour
wait without issuing a session. POST /v1/auth/mfa-reset/cancel with the emailed token
from /mfa-reset/cancel#token=… cancels it. Both return 204, 400 invalid_token for
invalid links, 429 on throttling, and confirmation can return 401 invalid_credentials.
At maturity the mail worker removes TOTP and recovery codes and revokes every session
and outstanding sign-in challenge. User-initiated MFA removal and suspension cancel a
pending recovery. Notify the address at each transition. Staff never receive proof material.
Record `auth.mfa_reset.confirmed`, `auth.mfa_reset.cancelled` (customer cancellation) and
`auth.mfa_reset.completed`. Staff starts and cancellations are covered by [admin.v1](admin.md).

## B12 account data

See [account data](account-data.md) for policy status, acceptance, export and deletion.

F12 requires current policy acceptance for protected product calls as defined in
[account data](account-data.md). A 403 policy_acceptance_required refreshes Me and presents
the current pair in place. Do not replay writes. A browser-local tour dismissal contains
no account data and may survive sign-out.
