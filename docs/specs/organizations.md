# `organizations.v1`: organisations, members and invitations

- **Version:** 1 · **Status:** Accepted (2026-12-17) · **Phase:** B3
- **Decisions:** [ADR-0010](../adr/0010-product-grade-baseline.md) (tenancy),
  [ADR-0013](../adr/0013-own-authentication-service.md) (teams in Version 1)
- **Related:** [`auth.v1`](auth.md) · [`projects.v1`](projects.md)
- **Source of truth for shapes:** `apps/api/openapi.json` (tag `organizations`).

## 1. Model

- Every user-owned record belongs to exactly one **organisation**.
- A user belongs to organisations through **memberships**, each with one role.
- Registration creates a **personal organisation** (`personal: true`) with the user as its only
  owner. Personal organisations cannot have other members or invitations.
- A user can create **team organisations** and invite others.
- Each session has an **active organisation**, used by endpoints that work "in the current
  organisation" (projects). It is set at sign-in to the personal organisation (or the most
  recently used one) and changed with `PUT /v1/me/active-organization` ([`auth.v1`](auth.md) §7.7).

## 2. Roles

| Action | owner | admin | member |
| --- | --- | --- | --- |
| Read the organisation and its members | yes | yes | yes |
| Work with projects (create, edit, archive, restore) | yes | yes | yes |
| Rename the organisation | yes | yes | no |
| Invite with role `member` or `admin` · revoke invitations | yes | yes | no |
| Invite with role `owner` | yes | no | no |
| Change a member's role between `member` and `admin` · remove a `member` or `admin` | yes | yes | no |
| Grant or remove `owner`, remove an owner | yes | no | no |
| Request and stop deployments ([`deploy.v1`](deploy-protocol.md)) | yes | yes | yes |
| Register targets, approve deployments (also at the rig and with a recent code) | yes | yes | no |
| Leave | yes, unless the last owner | yes | yes |

Rules:

- **Last owner.** An organisation always has at least one owner. Demoting, removing or leaving as
  the last owner answers `409 conflict`.
- **Tenancy.** An organisation the user does not belong to, and anything inside it, answers
  `404 not_found`, never `403`. A member without the role for an action answers
  `403 forbidden`, because the organisation's existence is already known to them.
- **Immediate effect.** Roles are read from the database on every request, so a role change or
  removal takes effect on the member's next request; a removed member whose active organisation
  was that one falls back to their personal organisation.
- Every change writes an audit event ([`auth.v1`](auth.md) §10).

## 3. Endpoints

All need a session. `{organization_id}` must be an organisation the user belongs to.

| Method and path | Role | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /v1/organizations` | any user, verified email | `name` (1–80) | `201 Organization`; the creator is owner | 403 `email_not_verified`, 422 |
| `GET /v1/organizations/{organization_id}` | member | none | `200 Organization` | 404 |
| `PATCH /v1/organizations/{organization_id}` | admin | `name` | `200 Organization` | 403, 404, 409 (personal), 422 |
| `GET /v1/organizations/{organization_id}/members` | member | `?limit`, `?cursor` | `200 {"items": [Member], "next_cursor"}` | 404 |
| `PATCH /v1/organizations/{organization_id}/members/{user_id}` | admin (owner for `owner`) | `role` | `200 Member` | 403, 404, 409 (last owner) |
| `DELETE /v1/organizations/{organization_id}/members/{user_id}` | admin (owner for an owner); anyone for themselves (leave) | none | `204` | 403, 404, 409 (last owner, personal) |
| `POST /v1/organizations/{organization_id}/invitations` | admin (owner for `owner`), verified email | `email`, `role` | `201 Invitation` and an email | 403, 404, 409 (personal, already a member, pending invitation exists), 422, 429 |
| `GET /v1/organizations/{organization_id}/invitations` | admin | `?limit`, `?cursor` | `200 {"items": [Invitation], "next_cursor"}`: pending only | 403, 404 |
| `DELETE /v1/organizations/{organization_id}/invitations/{invitation_id}` | admin | none | `204` | 403, 404 |
| `POST /v1/invitations/accept` | any user, verified email | `token` | `200 Organization`; membership created | `400 invalid_token`, 403 `email_not_verified`, 429 |

Shapes:

- `Organization`: `id`, `name`, `personal`, `role` (the caller's), `created_at`.
- `Member`: `user_id`, `email`, `display_name`, `role`, `joined_at`.
- `Invitation`: `id`, `email`, `role`, `invited_by_user_id`, `created_at`, `expires_at`.

## 4. Invitations

- Sent to an email address, with a role. The token rules are those of [`auth.v1`](auth.md) §5
  (7 days, single-use, hashed, in the URL fragment).
- Accepting needs a signed-in user whose **verified** email address equals the invited address
  (case-insensitive). Any other user gets `400 invalid_token`, the same answer as for a bad
  token, so the endpoint does not reveal invitations.
- Someone without an account follows the link, registers with the invited address, verifies it,
  and accepts.
- A new invitation for the same address while one is pending answers `409 conflict`; revoke
  the old one first. Accepting marks the invitation used.

## 5. Pagination

Cursor pagination as in [API conventions §6](api-conventions.md): newest first, `limit` 1–100
(default 20).

## 6. Suspension (B13)

Preserve membership and reads. Cancel queued runs. New work including invitations,
agent calls, runs and deployment starts returns 403 organization_suspended.
Eligible non-staff members can still stop deployments.
