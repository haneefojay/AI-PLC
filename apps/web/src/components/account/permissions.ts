import type { Role } from "@aiplc/ts-contracts";

/**
 * What the caller's role allows in an organisation (organizations.md §2). Used only to decide
 * what the UI offers; the API enforces every rule and its denials are shown as they come.
 */

export function canRenameOrganization(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function canManageInvitations(role: Role): boolean {
  return role === "owner" || role === "admin";
}

/** Roles the caller may invite with. */
export function invitableRoles(role: Role): Role[] {
  if (role === "owner") return ["member", "admin", "owner"];
  if (role === "admin") return ["member", "admin"];
  return [];
}

/** Roles the caller may give `target` (empty when the caller may not change it). */
export function assignableRoles(caller: Role, target: Role): Role[] {
  if (caller === "owner") return ["member", "admin", "owner"];
  if (caller === "admin" && target !== "owner") return ["member", "admin"];
  return [];
}

/** Whether the caller may remove `target` (leaving is separate). */
export function canRemoveMember(caller: Role, target: Role): boolean {
  if (caller === "owner") return true;
  return caller === "admin" && target !== "owner";
}
