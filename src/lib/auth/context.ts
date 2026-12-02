import { cookies } from 'next/headers';
import { auth } from '@/lib/auth/server';
import { getDrizzle } from '@/data/db';
import { automationSettings, memberships, organizations } from '@/data/drizzle-schema';
import { desc, eq, inArray } from 'drizzle-orm';
import {
  computeStaffPermissions,
  isStaffRole,
  type StaffPermissions,
  type StaffRole,
} from './role';

export type { StaffPermissions };
export { computeStaffPermissions };

export const ACTIVE_ORG_COOKIE = 'umbrella_active_org';
export const PENDING_INVITE_COOKIE = 'umbrella_pending_invite';

export interface StaffOrgSummary {
  id: string;
  name: string;
  role: StaffRole;
  branchScopeIds: string[] | null;
}

export interface ActiveStaffContext {
  userId: string;
  email: string | null;
  name: string | null;
  orgId: string;
  orgName: string;
  role: StaffRole;
  branchScopeIds: string[] | null;
  availableOrgs: StaffOrgSummary[];
  permissions: StaffPermissions;
  isBranchAllowed: (branchId: string) => boolean;
}

export interface SerializableStaffContext {
  userId: string;
  email: string | null;
  name: string | null;
  orgId: string;
  orgName: string;
  role: StaffRole;
  branchScopeIds: string[] | null;
  availableOrgs: StaffOrgSummary[];
  permissions: StaffPermissions;
}

async function readCookieSafe(name: string): Promise<string | undefined> {
  try {
    const store = await cookies();
    return store.get(name)?.value;
  } catch {
    return undefined;
  }
}

export async function getActiveStaffContext(
  explicitOrgId?: string
): Promise<ActiveStaffContext> {
  const { data } = await auth.getSession();
  const user = data?.user;
  if (!user?.id) {
    throw new Error('UNAUTHORIZED');
  }

  const db = getDrizzle();
  const memRows = await db
    .select()
    .from(memberships)
    .where(eq(memberships.userId, user.id))
    .orderBy(desc(memberships.createdAt));

  if (memRows.length === 0) {
    throw new Error('NO_ORG_ACCESS');
  }

  const orgIds = Array.from(new Set(memRows.map((m) => m.orgId)));
  const orgRows = await db
    .select()
    .from(organizations)
    .where(inArray(organizations.id, orgIds));
  const orgNameMap = new Map(orgRows.map((o) => [o.id, o.name]));

  const availableOrgs: StaffOrgSummary[] = memRows.map((m) => ({
    id: m.orgId,
    name: orgNameMap.get(m.orgId) || m.orgId,
    role: isStaffRole(m.role) ? m.role : 'secretary',
    branchScopeIds: m.branchScopeIds && m.branchScopeIds.length > 0 ? m.branchScopeIds : null,
  }));

  let selected: StaffOrgSummary | undefined;
  if (explicitOrgId) {
    selected = availableOrgs.find((o) => o.id === explicitOrgId);
    if (!selected) {
      throw new Error('FORBIDDEN');
    }
  } else {
    const cookieOrgId = await readCookieSafe(ACTIVE_ORG_COOKIE);
    selected = (cookieOrgId ? availableOrgs.find((o) => o.id === cookieOrgId) : undefined) || availableOrgs[0];
  }

  const autoRows = await db
    .select({ secretaryCanViewClinical: automationSettings.secretaryCanViewClinical })
    .from(automationSettings)
    .where(eq(automationSettings.orgId, selected.id))
    .limit(1);

  const secretaryCanViewClinical = Boolean(autoRows[0]?.secretaryCanViewClinical);
  const permissions = computeStaffPermissions(selected.role, secretaryCanViewClinical);
  const allowedSet = selected.branchScopeIds ? new Set(selected.branchScopeIds) : null;

  return {
    userId: user.id,
    email: user.email ?? null,
    name: user.name ?? null,
    orgId: selected.id,
    orgName: selected.name,
    role: selected.role,
    branchScopeIds: selected.branchScopeIds,
    availableOrgs,
    permissions,
    isBranchAllowed: (branchId: string) => {
      if (!allowedSet) return true;
      return allowedSet.has(branchId);
    },
  };
}

export async function requireStaffPermission(
  permission: keyof StaffPermissions,
  opts?: { orgId?: string; branchId?: string }
): Promise<ActiveStaffContext> {
  const ctx = await getActiveStaffContext(opts?.orgId);
  if (!ctx.permissions[permission]) {
    throw new Error('FORBIDDEN');
  }
  if (opts?.branchId && !ctx.isBranchAllowed(opts.branchId)) {
    throw new Error('FORBIDDEN');
  }
  return ctx;
}

export function serializeStaffContext(ctx: ActiveStaffContext): SerializableStaffContext {
  return {
    userId: ctx.userId,
    email: ctx.email,
    name: ctx.name,
    orgId: ctx.orgId,
    orgName: ctx.orgName,
    role: ctx.role,
    branchScopeIds: ctx.branchScopeIds,
    availableOrgs: ctx.availableOrgs,
    permissions: ctx.permissions,
  };
}
