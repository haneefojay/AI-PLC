import { describe, expect, it } from "vitest";

import {
  assignableRoles,
  canManageInvitations,
  canRemoveMember,
  canRenameOrganization,
  invitableRoles,
} from "./permissions";

describe("organisation permissions (organizations.md §2)", () => {
  it("lets owners and admins rename and manage invitations, not members", () => {
    expect(canRenameOrganization("owner")).toBe(true);
    expect(canRenameOrganization("admin")).toBe(true);
    expect(canRenameOrganization("member")).toBe(false);
    expect(canManageInvitations("member")).toBe(false);
  });

  it("only owners invite owners", () => {
    expect(invitableRoles("owner")).toContain("owner");
    expect(invitableRoles("admin")).toEqual(["member", "admin"]);
    expect(invitableRoles("member")).toEqual([]);
  });

  it("admins change member and admin roles but never touch owners", () => {
    expect(assignableRoles("admin", "member")).toEqual(["member", "admin"]);
    expect(assignableRoles("admin", "owner")).toEqual([]);
    expect(assignableRoles("owner", "owner")).toContain("member");
    expect(assignableRoles("member", "member")).toEqual([]);
  });

  it("admins remove members and admins; only owners remove owners", () => {
    expect(canRemoveMember("admin", "admin")).toBe(true);
    expect(canRemoveMember("admin", "owner")).toBe(false);
    expect(canRemoveMember("owner", "owner")).toBe(true);
    expect(canRemoveMember("member", "member")).toBe(false);
  });
});
