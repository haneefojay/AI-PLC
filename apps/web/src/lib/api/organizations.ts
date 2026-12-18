import type { Role } from "@aiplc/ts-contracts";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import { api, unwrap } from "./client";

/** `organizations.v1` (docs/specs/organizations.md). */

export const organizationKey = (organizationId: string) =>
  ["organizations", organizationId] as const;

export function organizationQuery(organizationId: string) {
  return queryOptions({
    queryKey: organizationKey(organizationId),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/organizations/{organization_id}", {
          params: { path: { organization_id: organizationId } },
          signal,
        }),
      ),
  });
}

export function membersQuery(organizationId: string) {
  return infiniteQueryOptions({
    queryKey: [...organizationKey(organizationId), "members"] as const,
    queryFn: ({ signal, pageParam }) =>
      unwrap(
        api.GET("/v1/organizations/{organization_id}/members", {
          params: {
            path: { organization_id: organizationId },
            query: { limit: 100, cursor: pageParam ?? undefined },
          },
          signal,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export function invitationsQuery(organizationId: string) {
  return infiniteQueryOptions({
    queryKey: [...organizationKey(organizationId), "invitations"] as const,
    queryFn: ({ signal, pageParam }) =>
      unwrap(
        api.GET("/v1/organizations/{organization_id}/invitations", {
          params: {
            path: { organization_id: organizationId },
            query: { limit: 100, cursor: pageParam ?? undefined },
          },
          signal,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export function createOrganization(name: string) {
  return unwrap(api.POST("/v1/organizations", { body: { name } }));
}

export function renameOrganization(organizationId: string, name: string) {
  return unwrap(
    api.PATCH("/v1/organizations/{organization_id}", {
      params: { path: { organization_id: organizationId } },
      body: { name },
    }),
  );
}

export function changeMemberRole(organizationId: string, userId: string, role: Role) {
  return unwrap(
    api.PATCH("/v1/organizations/{organization_id}/members/{user_id}", {
      params: { path: { organization_id: organizationId, user_id: userId } },
      body: { role },
    }),
  );
}

/** Remove a member, or leave when `userId` is the caller. */
export async function removeMember(organizationId: string, userId: string): Promise<void> {
  await unwrap(
    api.DELETE("/v1/organizations/{organization_id}/members/{user_id}", {
      params: { path: { organization_id: organizationId, user_id: userId } },
    }),
  );
}

export function inviteMember(organizationId: string, email: string, role: Role) {
  return unwrap(
    api.POST("/v1/organizations/{organization_id}/invitations", {
      params: { path: { organization_id: organizationId } },
      body: { email, role },
    }),
  );
}

export async function revokeInvitation(organizationId: string, invitationId: string) {
  await unwrap(
    api.DELETE("/v1/organizations/{organization_id}/invitations/{invitation_id}", {
      params: { path: { organization_id: organizationId, invitation_id: invitationId } },
    }),
  );
}

export function acceptInvitation(token: string) {
  return unwrap(api.POST("/v1/invitations/accept", { body: { token } }));
}
