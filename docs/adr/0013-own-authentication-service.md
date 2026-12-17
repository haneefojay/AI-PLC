# ADR-0013: Run our own authentication service inside the API

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola
- **Supersedes:** the "managed provider" bullet of [ADR-0010](0010-product-grade-baseline.md)

## Context

From B3 every record has an owner (ADR-0010), so the product needs sign-in, organisations and
sessions. ADR-0010 assumed a managed provider (Clerk or Supabase Auth) and reserved this ADR to
pick one.

Zoralogic is a product that will be sold, not a demonstration. Identity is at the centre of
tenancy, run provenance (who ran what), on-site approval for hardware deployment (ADR-0009) and,
later, teams and billing. Those flows need data and rules we control: roles per organisation,
recent re-authentication before approving or deploying, an audit trail of security events, and
a path to an on-premises or offline edition for plants that cannot depend on a third-party
sign-in service.

Building our own authentication does **not** mean writing our own cryptography. Every security
primitive comes from a maintained library: Argon2id password hashing (pwdlib over argon2-cffi),
random tokens (Python's `secrets`), TOTP (pyotp), and authenticated encryption for TOTP secrets
at rest (`cryptography`'s AES-GCM).

## Options considered

1. **Clerk.** Strong Next.js SDK, hosted sign-in screens and organisations. Rejected: identity
   and organisation data live with the vendor; cost per monthly active user once past the free
   tier; flows such as step-up for approval and the audit trail would have to be fitted around
   the vendor's model; no on-premises or offline edition is possible.
2. **Supabase Auth.** Open source and self-hostable. Rejected: it brings its own Postgres schema
   and services alongside ours, no first-class signed user-lifecycle events, a heavy local stack
   for an 8 GB laptop, and the same split between their user model and our tenancy.
3. **Better Auth.** An open-source TypeScript library. Rejected: it runs in the Next.js server,
   which would put identity, sessions and passwords in the web tier, while the API, worker and
   audit log are in Python. We want everything server-side in one place.
4. **Our own service in the FastAPI API.** Users, organisations, memberships, invitations,
   sessions, email verification, password reset, MFA and audit events live in our Postgres, in
   tables we create and migrate. More work up front, done once and done properly.

## Decision

Option 4. The API owns identity completely:

- **Everything server-side.** The Next.js app never handles passwords, hashes or session
  tokens and holds no auth logic beyond redirecting on `401`. The API is served on the same
  origin as the web app (Next.js rewrites `/api/*` to the API in development and production),
  so the session cookie is first-party and authentication needs no CORS.
- **Opaque server sessions**, not JWTs: a random token in an `HttpOnly`, `Secure`,
  `SameSite=Lax` cookie (`__Host-` prefixed in production); only its SHA-256 hash is stored, so
  sessions can be listed and revoked instantly.
- **Target: OWASP ASVS level 2** for authentication, session management and authorisation.
  NIST SP 800-63B password rules; no account enumeration; progressive rate limits in Redis;
  single-use, hashed, expiring tokens for verification, reset and invitations; optional TOTP MFA
  with recovery codes; recent re-authentication (10 minutes) before approving a program,
  deploying to hardware or changing security settings.
- **Own UUID primary keys** for users, plus an `external_identities` table so that Google
  sign-in can be added later without a schema change.
- **Teams in Version 1.** Organisations have owners, admins and members, with invitations by
  email. Single sign-on and billing stay in "Later".
- **Email** is sent by the worker through the job queue ([ADR-0015](0015-taskiq-redis-streams-queue.md)),
  with fastapi-mail over SMTP; Mailpit catches mail in development.

The contract is [`auth.v1`](../specs/auth.md), [`organizations.v1`](../specs/organizations.md)
and the [session policy](../specs/session-policy.md).

## Consequences

- We own the security of sign-in. Mitigations: proven libraries for every primitive, the ASVS
  checklist in B3's implementation notes, security tests for every flow, and the internal
  security review before the beta (ADR-0010, B12).
- No per-user cost and no vendor lock-in; an on-premises or offline edition stays possible.
- More B3 work: registration, verification, reset, MFA, sessions, invitations and audit, plus
  the F3 screens for each (no hosted sign-in pages).
- Email deliverability becomes ours: a domain mailbox with SPF, DKIM and DMARC before the beta
  (B12).
- Social sign-in (Google) and passkeys are later additions on the same model.
- We would know this was wrong if security maintenance began to crowd out product work; the
  session and identity model is ours either way, so a provider could still be put in front of it.
