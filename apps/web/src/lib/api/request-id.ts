/**
 * A client-generated X-Request-ID: 32 lowercase hex characters, inside the API's accepted
 * 8–128 characters from `A-Z a-z 0-9 . _ -` (api-conventions §2).
 */
export function newRequestId(): string {
  return crypto.randomUUID().replaceAll("-", "");
}
