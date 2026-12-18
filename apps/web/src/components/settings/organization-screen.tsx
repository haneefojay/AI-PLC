"use client";

import type { Invitation, Member, Organization, Role } from "@aiplc/ts-contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BuildingIcon, MailPlusIcon, UsersIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { CreateOrganizationDialog } from "@/components/account/create-organization-dialog";
import {
  assignableRoles,
  canManageInvitations,
  canRemoveMember,
  canRenameOrganization,
  invitableRoles,
} from "@/components/account/permissions";
import { ROLE_LABELS } from "@/components/account/role";
import { EmptyState } from "@/components/domain/empty-state";
import { ErrorState } from "@/components/domain/error-state";
import { Field, SubmitError } from "@/components/forms/form-kit";
import { fieldErrors, formError } from "@/components/forms/field-errors";
import { useRetryAfter } from "@/components/forms/use-countdown";
import { RenameInput } from "@/components/projects/projects-screen";
import { useMe } from "@/components/session/session";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { meKey } from "@/lib/api/auth";
import { isApiError } from "@/lib/api/errors";
import {
  changeMemberRole,
  invitationsQuery,
  inviteMember,
  membersQuery,
  organizationKey,
  organizationQuery,
  removeMember,
  renameOrganization,
  revokeInvitation,
} from "@/lib/api/organizations";
import { formatDate } from "@/lib/time";

import { SettingsLayout, SettingsSection } from "./settings-layout";

function messageFor(error: unknown): string {
  if (isApiError(error) && error.code === "conflict" && /owner/i.test(error.message)) {
    return "An organisation needs at least one owner. Make someone else an owner first.";
  }
  return isApiError(error) ? error.message : "Something went wrong. Try again.";
}

/** `/settings/organization` (design spec §12.9): the active organisation. */
export function OrganizationScreen() {
  const me = useMe().data;
  const organizationId = me?.active_organization_id ?? null;
  const query = useQuery({
    ...organizationQuery(organizationId ?? ""),
    enabled: Boolean(organizationId),
  });
  const organization = query.data;

  let body;
  if (!me || (organizationId && query.isPending)) {
    body = <Skeleton className="h-40 w-full" />;
  } else if (!organizationId) {
    body = (
      <EmptyState
        icon={BuildingIcon}
        title="No active organisation"
        description="Choose an organisation in the header to manage it."
      />
    );
  } else if (query.isError) {
    body = (
      <ErrorState
        title="Could not load the organisation"
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  } else if (organization) {
    body = <OrganizationDetail organization={organization} myUserId={me.user.id} />;
  }

  return (
    <SettingsLayout current="organization" title={organization?.name ?? "Organisation"}>
      {organization ? (
        <p className="-mt-3 text-body-md text-fg-muted">
          {organization.personal ? "Personal organisation" : "Team organisation"} · You are{" "}
          {organization.role === "owner"
            ? "an owner"
            : organization.role === "admin"
              ? "an admin"
              : "a member"}
        </p>
      ) : null}
      {body}
    </SettingsLayout>
  );
}

function OrganizationDetail({
  organization,
  myUserId,
}: {
  organization: Organization;
  myUserId: string;
}) {
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  if (organization.personal) {
    return (
      <SettingsSection id="members" title="Members">
        <p className="text-body-md">
          Personal organisations have one member: you. Create a team organisation to work with
          others.
        </p>
        <div>
          <Button onClick={() => setCreating(true)}>Create team organisation</Button>
        </div>
        <CreateOrganizationDialog
          open={creating}
          onOpenChange={setCreating}
          onCreated={() => router.refresh()}
        />
      </SettingsSection>
    );
  }
  return (
    <>
      {canRenameOrganization(organization.role) ? (
        <NameSection organization={organization} />
      ) : null}
      <MembersSection organization={organization} myUserId={myUserId} />
      {canManageInvitations(organization.role) ? (
        <InvitationsSection organization={organization} />
      ) : null}
    </>
  );
}

function NameSection({ organization }: { organization: Organization }) {
  const [editing, setEditing] = useState(false);
  const queryClient = useQueryClient();
  const rename = useMutation({
    mutationFn: (name: string) => renameOrganization(organization.id, name),
    onSuccess: (next) => {
      queryClient.setQueryData(organizationKey(organization.id), next);
      void queryClient.invalidateQueries({ queryKey: meKey });
    },
    onError: (error) => toast.error("Could not rename", { description: messageFor(error) }),
  });
  return (
    <SettingsSection id="name" title="Name">
      <div className="flex items-center gap-2">
        {editing ? (
          <RenameInput
            label="Organisation name"
            initial={organization.name}
            onCancel={() => setEditing(false)}
            onSave={(name) => {
              setEditing(false);
              if (name !== organization.name) rename.mutate(name);
            }}
          />
        ) : (
          <>
            <span className="text-body-md">{organization.name}</span>
            <Button variant="outline" size="xs" onClick={() => setEditing(true)}>
              Rename
            </Button>
          </>
        )}
      </div>
    </SettingsSection>
  );
}

function MembersSection({
  organization,
  myUserId,
}: {
  organization: Organization;
  myUserId: string;
}) {
  const query = useInfiniteQuery(membersQuery(organization.id));
  const members = query.data?.pages.flatMap((p) => p.items) ?? [];
  let body;
  if (query.isPending) body = <Skeleton className="h-20 w-full" />;
  else if (query.isError)
    body = (
      <ErrorState
        title="Could not load the members"
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  else
    body = (
      <>
        <Table aria-label="Members">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Member</TableHead>
              <TableHead className="w-36">Role</TableHead>
              <TableHead className="w-28">Joined</TableHead>
              <TableHead className="w-24">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => (
              <MemberRow
                key={member.user_id}
                member={member}
                organization={organization}
                isMe={member.user_id === myUserId}
              />
            ))}
          </TableBody>
        </Table>
        {query.hasNextPage ? (
          <Button
            variant="outline"
            size="sm"
            className="w-fit"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            Load more
          </Button>
        ) : null}
      </>
    );
  return (
    <SettingsSection id="members" title="Members">
      {body}
    </SettingsSection>
  );
}

function MemberRow({
  member,
  organization,
  isMe,
}: {
  member: Member;
  organization: Organization;
  isMe: boolean;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [confirm, setConfirm] = useState<"remove" | "leave" | null>(null);
  const roles = assignableRoles(organization.role, member.role);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: [...organizationKey(organization.id), "members"] });
  const changeRole = useMutation({
    mutationFn: (role: Role) => changeMemberRole(organization.id, member.user_id, role),
    onSuccess: async () => {
      await refresh();
      if (isMe) {
        void queryClient.invalidateQueries({ queryKey: organizationKey(organization.id) });
        void queryClient.invalidateQueries({ queryKey: meKey });
      }
    },
    onError: (error) =>
      toast.error("Could not change the role", { description: messageFor(error) }),
  });
  const remove = useMutation({
    mutationFn: () => removeMember(organization.id, member.user_id),
    onSuccess: async () => {
      if (isMe) {
        // Leaving: the API falls back to the personal organisation.
        queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
        await queryClient.invalidateQueries({ queryKey: meKey });
        toast(`You left ${organization.name}.`);
        router.push("/projects");
        return;
      }
      await refresh();
      toast(`${member.display_name} was removed.`);
    },
    onError: (error) =>
      toast.error(isMe ? "Could not leave the organisation" : "Could not remove the member", {
        description: messageFor(error),
      }),
  });
  return (
    <TableRow data-member={member.user_id}>
      <TableCell className="py-2">
        <div className="text-title-sm">
          {member.display_name}
          {isMe ? <span className="font-normal text-fg-muted"> (you)</span> : null}
        </div>
        <div className="text-body-sm text-fg-muted">{member.email}</div>
      </TableCell>
      <TableCell className="py-2">
        {roles.length > 0 ? (
          <Select
            value={member.role}
            disabled={changeRole.isPending}
            onValueChange={(value) => changeRole.mutate(value as Role)}
          >
            <SelectTrigger size="sm" aria-label={`Role of ${member.display_name}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(roles.includes(member.role) ? roles : [member.role, ...roles]).map((role) => (
                <SelectItem key={role} value={role}>
                  {ROLE_LABELS[role]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Badge variant="outline">{ROLE_LABELS[member.role]}</Badge>
        )}
      </TableCell>
      <TableCell className="py-2 text-body-sm">{formatDate(member.joined_at)}</TableCell>
      <TableCell className="py-1.5 text-right">
        {isMe ? (
          <Button variant="outline" size="xs" onClick={() => setConfirm("leave")}>
            Leave
          </Button>
        ) : canRemoveMember(organization.role, member.role) ? (
          <Button
            variant="outline"
            size="xs"
            aria-label={`Remove ${member.display_name}`}
            onClick={() => setConfirm("remove")}
          >
            Remove
          </Button>
        ) : null}
        <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {confirm === "leave"
                  ? `Leave ${organization.name}?`
                  : `Remove ${member.display_name}?`}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {confirm === "leave"
                  ? "You lose access to its projects at once. An owner or admin can invite you again."
                  : "They lose access to this organisation's projects at once. You can invite them again."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => remove.mutate()}>
                {confirm === "leave" ? "Leave organisation" : "Remove member"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </TableCell>
    </TableRow>
  );
}

function InvitationsSection({ organization }: { organization: Organization }) {
  const query = useInfiniteQuery(invitationsQuery(organization.id));
  const invitations = query.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <SettingsSection
      id="invitations"
      title="Invitations"
      description="People you invite get an email with a link that works for 7 days, once, and only for that address."
    >
      <InviteForm organization={organization} />
      {query.isPending ? (
        <Skeleton className="h-10 w-full" />
      ) : query.isError ? (
        <ErrorState
          title="Could not load the invitations"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : invitations.length === 0 ? (
        <EmptyState icon={UsersIcon} title="No pending invitations." className="p-0" />
      ) : (
        <Table aria-label="Pending invitations">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Email</TableHead>
              <TableHead className="w-24">Role</TableHead>
              <TableHead className="w-28">Sent</TableHead>
              <TableHead className="w-28">Expires</TableHead>
              <TableHead className="w-24">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invitations.map((invitation) => (
              <InvitationRow
                key={invitation.id}
                invitation={invitation}
                organizationId={organization.id}
              />
            ))}
          </TableBody>
        </Table>
      )}
    </SettingsSection>
  );
}

function InvitationRow({
  invitation,
  organizationId,
}: {
  invitation: Invitation;
  organizationId: string;
}) {
  const queryClient = useQueryClient();
  const revoke = useMutation({
    mutationFn: () => revokeInvitation(organizationId, invitation.id),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: [...organizationKey(organizationId), "invitations"],
      }),
    onError: (error) =>
      toast.error("Could not revoke the invitation", { description: messageFor(error) }),
  });
  return (
    <TableRow data-invitation={invitation.id}>
      <TableCell className="py-2">{invitation.email}</TableCell>
      <TableCell className="py-2">{ROLE_LABELS[invitation.role]}</TableCell>
      <TableCell className="py-2 text-body-sm">{formatDate(invitation.created_at)}</TableCell>
      <TableCell className="py-2 text-body-sm">{formatDate(invitation.expires_at)}</TableCell>
      <TableCell className="py-1.5 text-right">
        <Button
          variant="outline"
          size="xs"
          aria-label={`Revoke the invitation for ${invitation.email}`}
          disabled={revoke.isPending}
          onClick={() => revoke.mutate()}
        >
          Revoke
        </Button>
      </TableCell>
    </TableRow>
  );
}

function InviteForm({ organization }: { organization: Organization }) {
  const roles = invitableRoles(organization.role);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => inviteMember(organization.id, email.trim(), role),
    onSuccess: (invitation) => {
      setEmail("");
      toast(`Invitation sent to ${invitation.email}.`);
      void queryClient.invalidateQueries({
        queryKey: [...organizationKey(organization.id), "invitations"],
      });
    },
  });
  const wait = useRetryAfter(mutation.error);
  const errors = fieldErrors(mutation.error);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (email.trim() && wait === 0) mutation.mutate();
  };
  const conflict =
    isApiError(mutation.error) && mutation.error.code === "conflict" ? mutation.error : null;
  return (
    <form onSubmit={submit} className="flex flex-col gap-2" noValidate>
      <div className="flex flex-wrap items-end gap-2">
        <Field
          className="min-w-64 flex-1"
          label="Email address"
          name="email"
          type="email"
          autoComplete="off"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            mutation.reset();
          }}
          error={errors.email}
        />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="invite-role">Role</Label>
          <Select value={role} onValueChange={(value) => setRole(value as Role)}>
            <SelectTrigger id="invite-role" className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {roles.map((r) => (
                <SelectItem key={r} value={r}>
                  {ROLE_LABELS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" disabled={!email.trim() || mutation.isPending || wait > 0}>
          <MailPlusIcon aria-hidden="true" />
          {mutation.isPending ? "Sending" : "Invite"}
        </Button>
      </div>
      <SubmitError
        error={conflict ? null : formError(mutation.error, ["email", "role"])}
        secondsLeft={wait}
        title="Could not send the invitation"
      />
      {conflict ? <SubmitError error={conflict} title="Could not send the invitation" /> : null}
    </form>
  );
}
