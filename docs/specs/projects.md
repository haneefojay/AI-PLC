# `projects.v1`: projects in the active organisation

- **Version:** 1 · **Status:** Accepted (2026-12-17) · **Phase:** B3
- **Related:** [`organizations.v1`](organizations.md) · [`auth.v1`](auth.md) · [API conventions](api-conventions.md)
- **Source of truth for shapes:** `apps/api/openapi.json` (tag `projects`).

A project groups an engineer's work on one process: its programs, runs and reports (from B4).
Projects belong to an organisation, and every endpoint here works in the session's **active
organisation** ([`organizations.v1`](organizations.md) §1). Every member of the organisation can
create, edit, archive and restore its projects.

## Endpoints

All need a session.

| Method and path | Body or query | Success | Errors |
| --- | --- | --- | --- |
| `GET /v1/projects` | `?status=active\|archived` (default `active`), `?q=` (name contains, case-insensitive, 1–120), `?limit`, `?cursor` | `200 {"items": [Project], "next_cursor"}` | 422 |
| `POST /v1/projects` | `name`, `description` (optional) | `201 Project` | 422 |
| `GET /v1/projects/{project_id}` | none | `200 Project` (active or archived) | 404 |
| `PATCH /v1/projects/{project_id}` | `name` and/or `description` | `200 Project` | 404, `409 conflict` (archived), 422 |
| `POST /v1/projects/{project_id}/archive` | none | `200 Project` | 404 |
| `POST /v1/projects/{project_id}/restore` | none | `200 Project` | 404 |

`Project`: `id`, `organization_id`, `name`, `description` (string or null), `created_by_user_id`,
`created_at`, `updated_at`, `archived_at` (null when active).

## Rules

- `name`: trimmed, 1–120 characters. `description`: trimmed, at most 2000 characters; an empty
  string clears it to null. Names need not be unique.
- **Archive** hides a project from the default list and makes it read-only (edits answer `409`).
  Nothing is deleted. Archiving an archived project, or restoring an active one, returns it
  unchanged (idempotent).
- **Tenancy.** A project in another organisation, including one of the user's other
  organisations that is not active, answers `404 not_found`.
- Lists are newest first (ids are UUIDv7, so time-ordered); cursors are opaque.
- Deleting projects is not offered in B3 (Candidate / Deferred).
