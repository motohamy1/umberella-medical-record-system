'use server';

import { cookies } from 'next/headers';
import { z } from 'zod';
import { auth } from '@/lib/auth/server';
import {
  ACTIVE_ORG_COOKIE,
  PENDING_INVITE_COOKIE,
  getActiveStaffContext,
  requireStaffPermission,
  serializeStaffContext,
  type SerializableStaffContext,
} from '@/lib/auth/context';
import type { StaffRole } from '@/lib/auth/role';
import {
  acceptStaffInvitation,
  createStaffInvitation,
  listTeamAndInvites,
  removeMembership,
  revokeInvitation,
  updateMembership,
  type StaffInvitationRecord,
  type TeamMemberRecord,
} from './repository';

export interface TeamActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

function wrapErr<T>(err: unknown, fallback: string): TeamActionResult<T> {
  return { success: false, error: err instanceof Error ? err.message : fallback };
}

export async function getCurrentStaffContextAction(): Promise<
  TeamActionResult<SerializableStaffContext>
> {
  try {
    const ctx = await getActiveStaffContext();
    return { success: true, data: serializeStaffContext(ctx) };
  } catch (err) {
    return wrapErr(err, 'Failed to resolve staff context');
  }
}

export async function switchActiveOrgAction(
  orgId: string
): Promise<TeamActionResult<SerializableStaffContext>> {
  try {
    const ctx = await getActiveStaffContext(orgId);
    const store = await cookies();
    store.set(ACTIVE_ORG_COOKIE, ctx.orgId, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 90,
    });
    return { success: true, data: serializeStaffContext(ctx) };
  } catch (err) {
    return wrapErr(err, 'Failed to switch clinic workspace');
  }
}

export async function listTeamAction(orgId?: string): Promise<
  TeamActionResult<{ members: TeamMemberRecord[]; invitations: StaffInvitationRecord[] }>
> {
  try {
    const ctx = await requireStaffPermission('canManageTeam', { orgId });
    const data = await listTeamAndInvites(ctx.orgId);
    return { success: true, data };
  } catch (err) {
    return wrapErr(err, 'Failed to list team members');
  }
}

const CreateInviteSchema = z.object({
  orgId: z.string().min(1).optional(),
  inviteeName: z.string().trim().min(2),
  email: z.string().trim().email().optional().or(z.literal('')),
  phone: z.string().trim().optional(),
  role: z.enum(['admin', 'doctor', 'secretary', 'nurse']),
  branchScopeIds: z.array(z.string()).nullable().optional(),
});

export async function createStaffInvitationAction(
  input: z.infer<typeof CreateInviteSchema>
): Promise<
  TeamActionResult<{
    invitation: StaffInvitationRecord;
    invitePath: string;
    whatsappShareUrl: string;
  }>
> {
  try {
    const parsed = CreateInviteSchema.parse(input);
    const ctx = await requireStaffPermission('canManageTeam', { orgId: parsed.orgId });

    // Branch admins may only invite staff within their own branch scope
    const scopedBranches = ctx.branchScopeIds
      ? (parsed.branchScopeIds || ctx.branchScopeIds).filter((id) => ctx.isBranchAllowed(id))
      : parsed.branchScopeIds ?? null;

    const { invitation, rawToken } = await createStaffInvitation({
      orgId: ctx.orgId,
      inviteeName: parsed.inviteeName,
      email: parsed.email || null,
      phone: parsed.phone || null,
      role: parsed.role,
      branchScopeIds: scopedBranches,
      invitedBy: ctx.email || ctx.name || ctx.userId,
    });

    const invitePath = `/invite/${rawToken}`;
    const phoneDigits = (parsed.phone || '').replace(/[^\d]/g, '');
    const waPrefix = phoneDigits
      ? `https://wa.me/${phoneDigits.startsWith('0') ? `20${phoneDigits.slice(1)}` : phoneDigits}`
      : 'https://wa.me/';
    const shareText = encodeURIComponent(
      `أهلاً ${parsed.inviteeName}، تم دعوتك للانضمام لعيادة ${ctx.orgName}. افتح الرابط للتسجيل بحسابك: `
    );

    return {
      success: true,
      data: {
        invitation,
        invitePath,
        whatsappShareUrl: `${waPrefix}?text=${shareText}`,
      },
    };
  } catch (err) {
    return wrapErr(err, 'Failed to create staff invitation');
  }
}

export async function revokeInvitationAction(
  orgId: string,
  inviteId: string
): Promise<TeamActionResult<{ ok: true }>> {
  try {
    const ctx = await requireStaffPermission('canManageTeam', { orgId });
    await revokeInvitation(ctx.orgId, inviteId);
    return { success: true, data: { ok: true } };
  } catch (err) {
    return wrapErr(err, 'Failed to revoke invitation');
  }
}

export async function updateMembershipAction(input: {
  orgId: string;
  membershipId: string;
  role: StaffRole;
  branchScopeIds: string[] | null;
}): Promise<TeamActionResult<{ ok: true }>> {
  try {
    const ctx = await requireStaffPermission('canManageTeam', { orgId: input.orgId });
    await updateMembership(ctx.orgId, input.membershipId, input.role, input.branchScopeIds);
    return { success: true, data: { ok: true } };
  } catch (err) {
    return wrapErr(err, 'Failed to update member access');
  }
}

export async function removeMembershipAction(
  orgId: string,
  membershipId: string
): Promise<TeamActionResult<{ ok: true }>> {
  try {
    const ctx = await requireStaffPermission('canManageTeam', { orgId });
    await removeMembership(ctx.orgId, membershipId);
    return { success: true, data: { ok: true } };
  } catch (err) {
    return wrapErr(err, 'Failed to remove member');
  }
}

export async function acceptStaffInvitationAction(
  rawToken: string
): Promise<TeamActionResult<{ orgId: string; role: StaffRole }>> {
  try {
    const { data } = await auth.getSession();
    const userId = data?.user?.id;
    if (!userId) throw new Error('UNAUTHORIZED');

    const res = await acceptStaffInvitation(rawToken, userId, data?.user?.email ?? null);
    const store = await cookies();
    store.set(ACTIVE_ORG_COOKIE, res.orgId, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 90,
    });
    store.delete(PENDING_INVITE_COOKIE);
    return { success: true, data: res };
  } catch (err) {
    return wrapErr(err, 'Failed to accept invitation');
  }
}

export async function stashPendingInviteCookieAction(rawToken: string): Promise<void> {
  const store = await cookies();
  store.set(PENDING_INVITE_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60,
  });
}
