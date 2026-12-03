import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { getDrizzle, requireDb } from '@/data/db';
import { memberships, organizations, staffInvitations } from '@/data/drizzle-schema';
import { isStaffRole, type StaffRole } from '@/lib/auth/role';

export interface TeamMemberRecord {
  id: string;
  userId: string;
  orgId: string;
  role: StaffRole;
  branchScopeIds: string[] | null;
  createdAt: string;
}

export interface StaffInvitationRecord {
  id: string;
  orgId: string;
  inviteeName: string;
  email: string | null;
  phone: string | null;
  role: StaffRole;
  branchScopeIds: string[] | null;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invitedBy: string;
  expiresAt: string;
  createdAt: string;
}

export interface InvitationPreview {
  id: string;
  orgId: string;
  orgName: string;
  inviteeName: string;
  role: StaffRole;
  branchScopeIds: string[] | null;
  status: string;
  expiresAt: string;
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

export function hashInviteToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function listTeamAndInvites(orgId: string): Promise<{
  members: TeamMemberRecord[];
  invitations: StaffInvitationRecord[];
}> {
  const db = getDrizzle();
  const [memRows, invRows] = await Promise.all([
    db
      .select()
      .from(memberships)
      .where(eq(memberships.orgId, orgId))
      .orderBy(desc(memberships.createdAt)),
    db
      .select()
      .from(staffInvitations)
      .where(eq(staffInvitations.orgId, orgId))
      .orderBy(desc(staffInvitations.createdAt)),
  ]);

  const now = Date.now();
  return {
    members: memRows.map((m) => ({
      id: m.id,
      userId: m.userId,
      orgId: m.orgId,
      role: isStaffRole(m.role) ? m.role : 'secretary',
      branchScopeIds: m.branchScopeIds && m.branchScopeIds.length > 0 ? m.branchScopeIds : null,
      createdAt: m.createdAt.toISOString(),
    })),
    invitations: invRows.map((i) => {
      const expired = i.status === 'pending' && i.expiresAt.getTime() <= now;
      return {
        id: i.id,
        orgId: i.orgId,
        inviteeName: i.inviteeName,
        email: i.email,
        phone: i.phone,
        role: isStaffRole(i.role) ? i.role : 'secretary',
        branchScopeIds: i.branchScopeIds && i.branchScopeIds.length > 0 ? i.branchScopeIds : null,
        status: expired ? 'expired' : (i.status as StaffInvitationRecord['status']),
        invitedBy: i.invitedBy,
        expiresAt: i.expiresAt.toISOString(),
        createdAt: i.createdAt.toISOString(),
      };
    }),
  };
}

export async function createStaffInvitation(params: {
  orgId: string;
  inviteeName: string;
  email?: string | null;
  phone?: string | null;
  role: StaffRole;
  branchScopeIds?: string[] | null;
  invitedBy: string;
}): Promise<{ invitation: StaffInvitationRecord; rawToken: string }> {
  const db = getDrizzle();
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashInviteToken(rawToken);
  const id = makeId('inv');
  const expiresAt = new Date(Date.now() + 48 * 3600_000);
  const branchScopeIds =
    params.branchScopeIds && params.branchScopeIds.length > 0 ? params.branchScopeIds : null;

  const [created] = await db
    .insert(staffInvitations)
    .values({
      id,
      orgId: params.orgId,
      inviteeName: params.inviteeName.trim(),
      email: params.email?.trim() || null,
      phone: params.phone?.trim() || null,
      role: params.role,
      branchScopeIds,
      tokenHash,
      status: 'pending',
      invitedBy: params.invitedBy,
      expiresAt,
    })
    .returning();

  return {
    rawToken,
    invitation: {
      id: created.id,
      orgId: created.orgId,
      inviteeName: created.inviteeName,
      email: created.email,
      phone: created.phone,
      role: isStaffRole(created.role) ? created.role : 'secretary',
      branchScopeIds:
        created.branchScopeIds && created.branchScopeIds.length > 0 ? created.branchScopeIds : null,
      status: 'pending',
      invitedBy: created.invitedBy,
      expiresAt: created.expiresAt.toISOString(),
      createdAt: created.createdAt.toISOString(),
    },
  };
}

export async function getInvitationByRawToken(rawToken: string): Promise<InvitationPreview | null> {
  if (!rawToken || rawToken.length < 16) return null;
  const db = getDrizzle();
  const tokenHash = hashInviteToken(rawToken);
  const rows = await db
    .select({
      id: staffInvitations.id,
      orgId: staffInvitations.orgId,
      orgName: organizations.name,
      inviteeName: staffInvitations.inviteeName,
      role: staffInvitations.role,
      branchScopeIds: staffInvitations.branchScopeIds,
      status: staffInvitations.status,
      expiresAt: staffInvitations.expiresAt,
    })
    .from(staffInvitations)
    .innerJoin(organizations, eq(organizations.id, staffInvitations.orgId))
    .where(eq(staffInvitations.tokenHash, tokenHash))
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  const isExpired = row.status === 'pending' && row.expiresAt.getTime() <= Date.now();
  return {
    id: row.id,
    orgId: row.orgId,
    orgName: row.orgName,
    inviteeName: row.inviteeName,
    role: isStaffRole(row.role) ? row.role : 'secretary',
    branchScopeIds: row.branchScopeIds && row.branchScopeIds.length > 0 ? row.branchScopeIds : null,
    status: isExpired ? 'expired' : row.status,
    expiresAt: row.expiresAt.toISOString(),
  };
}

export async function acceptStaffInvitation(
  rawToken: string,
  userId: string,
  userEmail?: string | null
): Promise<{ orgId: string; role: StaffRole }> {
  const tokenHash = hashInviteToken(rawToken);
  const sql = requireDb() as unknown as {
    query: (text: string, params?: unknown[]) => Promise<Array<Record<string, unknown>>>;
  };

  const rows = await sql.query(
    `SELECT id, org_id, email, role, branch_scope_ids, status, expires_at
     FROM staff_invitations
     WHERE token_hash = $1
     LIMIT 1`,
    [tokenHash]
  );

  const inv = rows[0];
  if (!inv) throw new Error('Invitation not found');
  if (inv.status !== 'pending') throw new Error('Invitation is no longer active');
  if (new Date(inv.expires_at as string).getTime() <= Date.now()) {
    await sql.query(`UPDATE staff_invitations SET status = 'expired' WHERE id = $1`, [inv.id]);
    throw new Error('Invitation has expired');
  }

  const invitedEmail = typeof inv.email === 'string' ? inv.email.trim().toLowerCase() : '';
  if (invitedEmail) {
    const callerEmail = typeof userEmail === 'string' ? userEmail.trim().toLowerCase() : '';
    if (!callerEmail || callerEmail !== invitedEmail) {
      throw new Error('This invitation was issued for a different email address');
    }
  }

  const orgId = inv.org_id as string;
  const role: StaffRole = isStaffRole(inv.role as string) ? (inv.role as StaffRole) : 'secretary';
  const branchScopeIds = (inv.branch_scope_ids as string[] | null) ?? null;

  const existing = await sql.query(
    `SELECT id FROM memberships WHERE user_id = $1 AND org_id = $2 LIMIT 1`,
    [userId, orgId]
  );

  if (existing[0]) {
    await sql.query(
      `UPDATE memberships SET role = $2, branch_scope_ids = $3 WHERE id = $1`,
      [existing[0].id, role, branchScopeIds]
    );
  } else {
    await sql.query(
      `INSERT INTO memberships (id, user_id, org_id, role, branch_scope_ids)
       VALUES ($1, $2, $3, $4, $5)`,
      [makeId('mem'), userId, orgId, role, branchScopeIds]
    );
  }

  await sql.query(
    `UPDATE staff_invitations SET status = 'accepted', accepted_by = $2 WHERE id = $1`,
    [inv.id, userId]
  );

  return { orgId, role };
}

export async function revokeInvitation(orgId: string, inviteId: string): Promise<void> {
  const db = getDrizzle();
  await db
    .update(staffInvitations)
    .set({ status: 'revoked' })
    .where(and(eq(staffInvitations.orgId, orgId), eq(staffInvitations.id, inviteId)));
}

export async function updateMembership(
  orgId: string,
  membershipId: string,
  role: StaffRole,
  branchScopeIds: string[] | null
): Promise<void> {
  const db = getDrizzle();
  const target = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.id, membershipId)))
    .limit(1);
  if (!target[0]) throw new Error('Membership not found');

  if (target[0].role === 'owner' && role !== 'owner') {
    const owners = await db
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, orgId), eq(memberships.role, 'owner')));
    if (owners.length <= 1) {
      throw new Error('Cannot downgrade the last clinic owner');
    }
  }

  await db
    .update(memberships)
    .set({
      role,
      branchScopeIds: branchScopeIds && branchScopeIds.length > 0 ? branchScopeIds : null,
    })
    .where(and(eq(memberships.orgId, orgId), eq(memberships.id, membershipId)));
}

export async function removeMembership(orgId: string, membershipId: string): Promise<void> {
  const db = getDrizzle();
  const target = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.id, membershipId)))
    .limit(1);
  if (!target[0]) return;

  if (target[0].role === 'owner') {
    const owners = await db
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, orgId), eq(memberships.role, 'owner')));
    if (owners.length <= 1) {
      throw new Error('Cannot remove the last clinic owner');
    }
  }

  await db
    .delete(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.id, membershipId)));
}
