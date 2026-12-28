# Account data and policy versions

B12 extends auth.v1 and admin.v1. Use the standard error envelope, trusted Origin
on writes and the existing ten-minute recent authentication check on export and self-deletion.

| Operation | Result |
| --- | --- |
| GET /v1/me/export | 200 private, non-cacheable ZIP. JSON records of profile, memberships, policy history and personal workspace, including run evidence. No credentials, shared content or staff notes. |
| POST /v1/me/terms | Supply terms_version and privacy_version shown to the user. 204 including repeats, 409 for stale versions. |
| DELETE /v1/me | 204 schedules deletion and clears the session. |
| POST /v1/admin/users/{user_id}/deletion | 204. Administrator write rules including reason and TOTP apply. Record admin.user.deletion_requested. |
| POST /v1/auth/deletion/cancel | 204 with token from /deletion/cancel#token=… after explicit confirmation, 400 for expired or spent link. No sign-in. |

Me includes policy with terms_version, privacy_version and accepted_at (null until
the current pair is accepted). F12 requires the current pair for protected product access. Policy texts are in
[terms](../product/terms.md) and [privacy](../product/privacy.md).

Reject duplicate requests, staff targets, last available owners of shared organisations and
personal deployments still pending or on a controller. Immediately invalidate sessions,
challenges and recovery, deny sign-in and send a seven-day single-use cancellation link.
Keep suspension independent. After seven days a worker rechecks eligibility, waits for
unfinished work and removes the personal workspace and account atomically. Preserve shared
projects, audit history and de-identified costs. A cancellation requires a fresh sign-in.

If there is no dispatch receipt for the cancellation notice at expiry, cancel
the deletion and record the failure. No session is restored. A successful SMTP
handoff is not proof of inbox delivery.

## F12 local policy enforcement

Serve the dated local drafts at `/terms` and `/privacy`. Require explicit acceptance of the
exact pair displayed. A mismatch blocks submission until a refresh loads matching texts.
Use new versions for reviewed launch texts, so draft acceptance never grants launch access.
In production the API must refuse startup while either local version is current or the
current pair lacks explicit release approval. Local builds continue to use the drafts.

GET /v1/me/terms returns the signed-in user's acceptance history, newest first, as an array
of terms_version, privacy_version and accepted_at. Never cache this history publicly.

Require acceptance on protected product and staff operations, including compile, ladder
and live run subscriptions. Keep public pages, authentication and recovery, GET /v1/me,
terms history and acceptance, export, self-deletion and cancellation available. Staff
route concealment still precedes the policy check. Existing authentication, recent proof,
Origin and permission requirements apply throughout.
