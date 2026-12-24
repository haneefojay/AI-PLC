/**
 * How the web server at the rig tells the API who is calling (docs/specs/deploy-protocol.md
 * section 4). `next start` cannot: its proxy passes a browser's `X-Forwarded-For` on as it is, and
 * adds no address of its own.
 */

export const PROOF_HEADER = "x-aiplc-site-proof";
export const MIN_SECRET_LENGTH = 32;

/**
 * Adds the address that this server saw, after any that were there already, and the secret that
 * proves that this server wrote it. A proof from outside never passes.
 *
 * @param {import("node:http").IncomingMessage} request
 * @param {string} secret
 */
export function vouch(request, secret) {
  const before = request.headers["x-forwarded-for"];
  const address = request.socket.remoteAddress ?? "unknown";
  request.headers["x-forwarded-for"] = before ? `${before}, ${address}` : address;
  delete request.headers[PROOF_HEADER];
  if (request.url?.startsWith("/api/")) request.headers[PROOF_HEADER] = secret;
}

/**
 * The secret, from the environment or the repository's `.env`.
 *
 * @param {Record<string, string | undefined>} environment
 * @param {Record<string, string | undefined>} file
 */
export function siteSecret(environment, file) {
  const secret = environment.AIPLC_SITE_WEB_SECRET ?? file.AIPLC_SITE_WEB_SECRET ?? "";
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `AIPLC_SITE_WEB_SECRET needs at least ${MIN_SECRET_LENGTH} characters (openssl rand -hex 32).`,
    );
  }
  return secret;
}
