# API conventions

- **Version:** 1 · **Status:** Accepted (2026-12-17) · **Phase:** B0
- **Applies to:** every HTTP and WebSocket endpoint of `apps/api`.
- **Source of truth for shapes:** the OpenAPI document exported to `apps/api/openapi.json`.

## 1. Versioning and paths

- Product endpoints live under `/v1`. Breaking changes create `/v2` for the affected resources;
  additive changes (new optional fields, new endpoints) do not.
- Operational endpoints are unversioned: `GET /health` (liveness) and `GET /ready` (readiness,
  added in B3: `200 {"status": "ready", "checks": {"database": "ok", "redis": "ok"}}`, or
  `503 service_unavailable` with one `details` entry per failing check,
  `{"check": "database", "status": "unavailable"}`).
- Resource paths are plural nouns in kebab-case (`/v1/plant-components`); identifiers are path
  segments (`/v1/runs/{run_id}`); actions that are not CRUD are sub-resources
  (`POST /v1/runs/{run_id}/cancel`).
- JSON field names are `snake_case`. Timestamps are ISO 8601 in UTC with a `Z` suffix.
  Identifiers are opaque strings (UUIDv7 from B3).

## 2. Request IDs

- Every response carries an `X-Request-ID` header.
- A client may send its own `X-Request-ID` (8 to 128 characters from `A-Z a-z 0-9 . _ -`); the
  API reuses it. Anything else is ignored and the API generates a new id.
- The id is bound to every log line written while handling the request and appears in error
  bodies as `request_id`, so a user-reported error can be traced in the logs.

## 3. Errors

Every error response, from every layer (validation, routing, body limit, domain logic, unhandled
exceptions), has this body:

```json
{
  "error": {
    "code": "not_found",
    "message": "Project not found.",
    "retryable": false,
    "request_id": "0b9c2e5f8a3d4e7f9a1b2c3d4e5f6a7b",
    "details": null
  }
}
```

| Field        | Type            | Meaning                                                                 |
| ------------ | --------------- | ----------------------------------------------------------------------- |
| `code`       | string          | Stable, machine-readable code from the table below. Clients branch on it |
| `message`    | string          | Human-readable, safe to show to users; never contains internals          |
| `retryable`  | boolean         | Whether repeating the same request later may succeed                    |
| `request_id` | string          | The request's `X-Request-ID`                                            |
| `details`    | array or null   | Optional structured detail, e.g. validation problems                    |

### Codes

| HTTP | `code`                | `retryable` | When                                                   |
| ---- | --------------------- | ----------- | ------------------------------------------------------ |
| 400  | `bad_request`         | false       | Malformed request not covered by validation            |
| 400  | `invalid_token`       | false       | An emailed token is unknown, expired or used (B3, `auth.v1`) |
| 401  | `unauthorized`        | false       | No valid session (from B3)                             |
| 401  | `invalid_credentials` | false       | Wrong email, password or code (B3, `auth.v1`)          |
| 403  | `forbidden`           | false       | Untrusted origin, or a role that may not do this (see §5) |
| 403 | `policy_acceptance_required` | false | Review and accept the current policy versions |
| 403  | `email_not_verified`  | false       | The action needs a verified email address (B3)         |
| 403  | `reauthentication_required` | false | The action needs a recent password or TOTP entry (B3)  |
| 403  | `mfa_required`        | false       | The action needs a recent TOTP or recovery code (B9)   |
| 403  | `mfa_setup_required`  | false       | The same, and the account has no TOTP yet (B9)         |
| 403  | `totp_required` | false | A staff write requires TOTP within ten minutes (B13) |
| 403  | `account_suspended` | false | Sign-in is suspended, disclosed after a correct password |
| 403  | `organization_suspended` | false | The organisation cannot start work |
| 403  | `ai_paused` | false | Platform staff have paused AI calls |
| 403  | `runs_paused` | false | Platform staff have paused new runs |
| 403  | `registration_closed` | false | The platform is closed to new registrations |
| 403  | `off_site`            | false       | Only possible on the computer at the rig (B9)          |
| 404  | `not_found`           | false       | Resource or route does not exist, or is another tenant's |
| 405  | `method_not_allowed`  | false       | Route exists, method does not                          |
| 409  | `conflict`            | false       | State conflict (for example, cancelling a finished run) |
| 409  | `approval_changed`    | false       | What was reviewed is no longer what would be deployed (B9) |
| 413  | `payload_too_large`   | false       | Body exceeds the limit (1 MB default)                  |
| 422  | `validation_error`    | false       | Body, query or path failed validation                  |
| 422  | `not_deployable`      | false       | The run does not qualify for the target; `details` has the reasons (B9) |
| 429  | `rate_limited`        | true        | Rate limit or quota exceeded; `Retry-After` header set |
| 500  | `internal_error`      | true        | Unhandled error; details only in logs                  |
| 503  | `service_unavailable` | true        | A dependency (database, queue, runtime) is unavailable |
| 504  | `timeout`             | true        | Work did not finish within its time limit (added in B1, `toolchain.v1`) |

New codes may be added; existing codes never change meaning.

### Validation details

For `validation_error`, `details` lists each problem without echoing the submitted value (which
could contain secrets):

```json
[{ "location": ["body", "name"], "message": "Field required", "type": "missing" }]
```

## 4. Idempotency (implemented in B4)

- `POST` endpoints that create long-running work (`POST /v1/runs`) accept an `Idempotency-Key`
  header (8 to 128 characters from `A-Z a-z 0-9 . _ : -`; anything else is `422`).
- The same key from the same user within 24 hours returns the original status and body instead
  of creating new work, also when both requests arrive at the same time. The same key with a
  different body returns `409 conflict`. Keys are scoped per user and per endpoint.

## 5. Authentication, authorization and tenancy (from B3)

- Requests are authenticated with an opaque **session cookie** issued by the API's own
  authentication service ([ADR-0013](../adr/0013-own-authentication-service.md),
  [`auth.v1`](auth.md)). The browser reaches the API on the web app's origin (`/api/*` is
  rewritten to the API), so the cookie is first-party.
- Every `POST`, `PUT`, `PATCH` and `DELETE` must carry an `Origin` (or `Referer`) from
  `AIPLC_TRUSTED_ORIGINS`; otherwise `403 forbidden` ([`auth.v1`](auth.md) §3).
- A resource belonging to another organisation returns `404 not_found`, never `403`, so the API
  does not confirm that it exists. `403 forbidden` is used only inside an organisation the user
  belongs to, when their role does not allow the action
  ([`organizations.v1`](organizations.md) §2).
- Every response carries `Cache-Control: no-store` unless an endpoint sets its own caching
  header (none does yet), so no browser or proxy keeps personal data, secrets or session state.

## 6. Pagination (from B3)

List endpoints use cursor pagination:

- Request: `?limit=` (1–100, default 20) and `?cursor=` (opaque, from the previous page).
- Response: `{"items": [...], "next_cursor": "..." | null}`.

## 7. Limits

- Request bodies are limited to 1 MB unless an endpoint documents otherwise.
- Interactive API docs (`/docs`) are disabled in production.

## 8. WebSocket conventions (from B4)

- Authenticated on connect with the session cookie; the handshake's `Origin` must be one of
  `AIPLC_TRUSTED_ORIGINS` (no exception for a missing `Origin`).
- Each message is a JSON event with `type`, `seq` (starting at 1, increasing by 1 per stream)
  and `ts`.
- Clients reconnect with the last `seq` they processed (`?after_seq=`) to receive missed events
  without duplicates.
- Errors are sent as `{"type": "error", "error": {…same envelope fields…}}` (no `seq`) before
  closing with a 4xxx close code that mirrors the HTTP status (4401, 4403, 4404, 4422), or 1011
  for a server failure. [`run-events.v1`](run-events.md) is the first stream.
