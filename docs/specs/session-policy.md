# Session policy

- **Version:** 1 · **Status:** Accepted (2026-12-17) · **Phase:** B3
- **Decision:** [ADR-0013](../adr/0013-own-authentication-service.md) · **Contract:** [`auth.v1`](auth.md)

OWASP ASVS 5.0 asks for session lifetimes to be documented and chosen from risk, not copied from
a table: V7.1.1 (documented inactivity and absolute timeouts, justified), V7.3.1 (inactivity
timeout enforced) and V7.3.2 (absolute maximum lifetime enforced). The often quoted "30 days" is
ASVS 4.0 level 1 guidance and does not apply here. This document is that record.

## Values

| Setting | Value | Configured by |
| --- | --- | --- |
| Inactivity (idle) timeout | **24 hours** | `AIPLC_SESSION_IDLE_TIMEOUT_SECONDS` |
| Absolute lifetime | **14 days** from sign-in | `AIPLC_SESSION_ABSOLUTE_LIFETIME_SECONDS` |
| Recent authentication (step-up) window | **10 minutes** | fixed in code |
| Second factor window (a code on this session, B9) | **10 minutes** | fixed in code |
| MFA challenge (password accepted, code pending) | **5 minutes** | fixed in code |
| Activity tracking precision | 5 minutes (`last_seen_at` is written at most once every 5 minutes) | fixed in code |

Both timeouts are enforced on the server for every request, whatever the cookie's own expiry.

## Why these values are acceptable

Zoralogic is a daily engineering tool. Signing engineers out after short breaks would push them
towards weaker habits (shared accounts, saved passwords in plain sight) without protecting what
matters. The high-impact actions are protected separately and do not rely on the session's age:

- **Step-up for high-impact actions.** Changing security settings needs the password or a TOTP code
  entered within the last 10 minutes on that session. Approving a deployment (B9), turning two-step
  verification off and getting new recovery codes need the second factor itself: a TOTP or recovery
  code within the last 10 minutes, never a password. A stolen or unattended session cannot push
  logic to a plant, and neither can a stolen password.
- **Stopping a machine is never held up.** Stopping a deployment needs only a signed-in member: no
  code, no password and no typed confirmation.
- **Cookie protections.** The token is opaque, random and stored only as a hash; the cookie is
  `HttpOnly` (unreadable by scripts), `Secure`, `SameSite=Lax` and `__Host-` prefixed in
  production (bound to the exact origin). State-changing requests also pass an `Origin` check.
- **Rotation.** A new token is issued at sign-in, after MFA, on re-authentication (step-up),
  when the active organisation changes, on a password change and when MFA is turned on or off,
  so a token seen before an authentication or privilege change is useless after it
  (ASVS 5.0 V7.2.4).
- **Revocation.** A password change revokes every other session; a password reset revokes all
  of them. Users can list their sessions (device, IP, last activity) and revoke any one, or all
  others, at any time. Sign-out revokes on the server, not only in the browser.
- **Concurrent sessions** (ASVS 5.0 V7.1.2). An account may hold any number of sessions at once
  (laptop, lab PC, phone); there is no maximum, so nothing happens at one. Each sign-in is
  rate-limited and audited, every session appears in the session list with its IP, user agent
  and last activity, and the owner can end any of them (step-up needed for sessions other than
  the current one). A cap that ends the oldest session is a Candidate if abuse is seen.
- **Hardware deployment** also needs a person on site (ADR-0009), independent of the session.

The 24-hour idle timeout ends a session left on a machine overnight or over a weekend; the
14-day absolute lifetime makes every user prove their password at least every two weeks, and
bounds the value of any token that leaks.

## Platform staff and account recovery

For admin.v1 only, MFA grants read access for 30 minutes. Writes need TOTP within
10 minutes. Staff cannot use deployment actions, including stop. Suspension and
completed support recovery revoke every session.

## Review triggers

Revisit these values when any of these happen: the product handles regulated data or customer
production plants at scale; a customer asks for stricter values (they stay configurable); or a security
review finds a reason. MFA became mandatory for approving deployments in B9; the values were reviewed then and kept.

## Candidate / Deferred

- **"This is a shared computer" at sign-in**, using short lifetimes (for example idle 30 minutes,
  absolute 12 hours) for university lab PCs and shared engineering stations. Recorded in B3's
  deferred items.
