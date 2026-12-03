import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from './drizzle-schema';
export { withDbRetry, isTransientDbError } from '@/lib/resilience/dbRetry';

const envLocal = path.join(process.cwd(), '.env.local');
const envDefault = path.join(process.cwd(), '.env');
if (fs.existsSync(envLocal)) {
  dotenv.config({ path: envLocal });
} else if (fs.existsSync(envDefault)) {
  dotenv.config({ path: envDefault });
}

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export function getDb(): NeonQueryFunction<false, false> | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return neon(url);
}

export function requireDb(): NeonQueryFunction<false, false> {
  const db = getDb();
  if (!db) {
    throw new Error('DATABASE_URL is required. Local JSON file storage has been removed.');
  }
  return db;
}

export function getDrizzle() {
  const sql = requireDb();
  return drizzle(sql, { schema });
}

export async function withTenantContext<T>(
  orgId: string,
  queries: (sql: NeonQueryFunction<false, false>) => Promise<T>
): Promise<T> {
  if (!orgId || !orgId.trim()) {
    throw new Error('Tenant orgId is required for RLS-scoped database access.');
  }
  const sql = requireDb();
  await sql`SELECT set_config('app.current_org_id', ${orgId}, false)`;
  return queries(sql);
}

export async function resolveTenantOrgId(explicitOrgId?: string | null): Promise<string> {
  if (explicitOrgId && explicitOrgId.trim()) {
    return explicitOrgId.trim();
  }

  let noOrgAccess = false;
  let hasNextRequestContext = true;
  const db = getDb();

  if (db) {
    try {
      const { cookies } = await import('next/headers');
      const cookieStore = await cookies().catch(() => null);
      if (!cookieStore) hasNextRequestContext = false;
      const { auth } = await import('@/lib/auth/server');
      const sessionRes = await auth.getSession().catch(() => null);
      const userId = sessionRes?.data?.user?.id;
      if (userId) {
        const cookieOrgId = cookieStore?.get('umbrella_active_org')?.value;
        const memRows = (await db`SELECT org_id FROM memberships WHERE user_id = ${userId} ORDER BY created_at DESC`) as Array<{ org_id: string }>;
        if (memRows.length > 0) {
          if (cookieOrgId && memRows.some((m) => m.org_id === cookieOrgId)) {
            return cookieOrgId;
          }
          return memRows[0].org_id;
        }
        noOrgAccess = true;
      }
    } catch {
      hasNextRequestContext = false;
    }
  }

  if (noOrgAccess) {
    throw new Error('NO_ORG_ACCESS');
  }

  if (process.env.NODE_ENV !== 'production' && !hasNextRequestContext) {
    if (process.env.DEFAULT_ORG_ID) return process.env.DEFAULT_ORG_ID;
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return 'org-demo-main';
  }

  if (process.env.VITEST || process.env.NODE_ENV === 'test') {
    return process.env.DEFAULT_ORG_ID || 'org-demo-main';
  }

  throw new Error('UNAUTHORIZED');
}
