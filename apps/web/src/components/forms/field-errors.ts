import { isApiError } from "@/lib/api/errors";

/**
 * Field errors from a `422 validation_error` (api-conventions.md): each `details` entry has a
 * `location` such as `["body", "password"]` and a `message`. Returns the first message per field.
 */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!isApiError(error) || error.code !== "validation_error" || !error.details) return {};
  const out: Record<string, string> = {};
  for (const detail of error.details) {
    const location = detail.location;
    const message = detail.message;
    if (!Array.isArray(location) || typeof message !== "string") continue;
    const field = location[location.length - 1];
    if (typeof field === "string" && !(field in out)) out[field] = message;
  }
  return out;
}

/**
 * The form-level message for an error: field errors are shown under their fields, so a 422 that
 * maps onto the form's fields gives none here.
 */
export function formError(error: unknown, fields: readonly string[]): unknown {
  if (!error) return null;
  const byField = fieldErrors(error);
  if (Object.keys(byField).some((field) => fields.includes(field))) return null;
  return error;
}
