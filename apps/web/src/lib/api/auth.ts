import type { Me } from "@aiplc/ts-contracts";
import { queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";
import { isApiError } from "./errors";

/**
 * `auth.v1` (docs/specs/auth.md). The browser never sees a token: the API's HttpOnly cookie is the
 * session, and every call goes through the same-origin /api rewrite.
 */

export const meKey = ["me"] as const;

/**
 * `GET /v1/me`. Resolves to `null` when there is no valid session (`401 unauthorized`), so public
 * pages can ask "who is signed in?" without the global 401 handler sending anyone to sign in.
 */
export const meQuery = queryOptions({
  queryKey: meKey,
  queryFn: async ({ signal }): Promise<Me | null> => {
    try {
      return await unwrap(api.GET("/v1/me", { signal }));
    } catch (error) {
      if (isApiError(error) && error.code === "unauthorized") return null;
      throw error;
    }
  },
  staleTime: 60_000,
});

export type SignInStatus = "signed_in" | "mfa_required";

export async function signIn(email: string, password: string): Promise<SignInStatus> {
  const result = await unwrap(api.POST("/v1/auth/sign-in", { body: { email, password } }));
  return result.status === "mfa_required" ? "mfa_required" : "signed_in";
}

export async function signInMfa(code: string): Promise<void> {
  await unwrap(api.POST("/v1/auth/sign-in/mfa", { body: { code } }));
}

export async function signOutRequest(): Promise<void> {
  await unwrap(api.POST("/v1/auth/sign-out"));
}

export async function register(body: {
  beta_token?: string;
  email: string;
  password: string;
  display_name: string;
}): Promise<void> {
  await unwrap(api.POST("/v1/auth/register", { body }));
}

export async function verifyEmail(token: string): Promise<void> {
  await unwrap(api.POST("/v1/auth/email-verification", { body: { token } }));
}

export async function resendVerification(): Promise<void> {
  await unwrap(api.POST("/v1/auth/email-verification/resend"));
}

export async function requestPasswordReset(email: string): Promise<void> {
  await unwrap(api.POST("/v1/auth/password-reset", { body: { email } }));
}

export async function confirmPasswordReset(token: string, newPassword: string): Promise<void> {
  await unwrap(
    api.POST("/v1/auth/password-reset/confirm", { body: { token, new_password: newPassword } }),
  );
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await unwrap(
    api.POST("/v1/auth/password", {
      body: { current_password: currentPassword, new_password: newPassword },
    }),
  );
}

/** Step-up (auth.md §7.4): exactly one of a password or a TOTP code. */
export async function reauthenticate(
  credential: { password: string } | { code: string },
): Promise<void> {
  await unwrap(api.POST("/v1/auth/reauthenticate", { body: credential }));
}

export async function updateDisplayName(displayName: string): Promise<Me> {
  return unwrap(api.PATCH("/v1/me", { body: { display_name: displayName } }));
}

export async function setActiveOrganization(organizationId: string): Promise<Me> {
  return unwrap(
    api.PUT("/v1/me/active-organization", { body: { organization_id: organizationId } }),
  );
}

// --- sessions -------------------------------------------------------------------------------

export const sessionsQuery = queryOptions({
  queryKey: ["auth", "sessions"] as const,
  queryFn: ({ signal }) => unwrap(api.GET("/v1/auth/sessions", { signal })),
});

export async function revokeSession(sessionId: string): Promise<void> {
  await unwrap(
    api.DELETE("/v1/auth/sessions/{session_id}", { params: { path: { session_id: sessionId } } }),
  );
}

export async function revokeOtherSessions(): Promise<void> {
  await unwrap(api.POST("/v1/auth/sessions/revoke-others"));
}

// --- MFA ------------------------------------------------------------------------------------

export const mfaQuery = queryOptions({
  queryKey: ["auth", "mfa"] as const,
  queryFn: ({ signal }) => unwrap(api.GET("/v1/auth/mfa", { signal })),
});

export function startTotpSetup() {
  return unwrap(api.POST("/v1/auth/mfa/totp/setup"));
}

export function confirmTotp(code: string) {
  return unwrap(api.POST("/v1/auth/mfa/totp/confirm", { body: { code } }));
}

export async function disableTotp(): Promise<void> {
  await unwrap(api.DELETE("/v1/auth/mfa/totp"));
}

export function regenerateRecoveryCodes() {
  return unwrap(api.POST("/v1/auth/mfa/recovery-codes"));
}

export async function recoverMfa(token: string, password?: string): Promise<void> {
  if (password === undefined) {
    await unwrap(api.POST("/v1/auth/mfa-reset/cancel", { body: { token } }));
  } else {
    await unwrap(api.POST("/v1/auth/mfa-reset/confirm", { body: { token, password } }));
  }
}

export async function cancelDeletion(token: string): Promise<void> {
  await unwrap(api.POST("/v1/auth/deletion/cancel", { body: { token } }));
}
