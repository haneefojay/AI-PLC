const DEFAULT_API_URL = "http://localhost:8000";

/** Base URL of the API, from NEXT_PUBLIC_API_URL, without a trailing slash. */
export function apiBaseUrl(env: string | undefined = process.env.NEXT_PUBLIC_API_URL): string {
  return (env && env.trim() !== "" ? env : DEFAULT_API_URL).replace(/\/+$/, "");
}

/** Absolute URL for an API path such as "/health". */
export function apiUrl(path: string, base: string = apiBaseUrl()): string {
  return `${base}/${path.replace(/^\/+/, "")}`;
}
