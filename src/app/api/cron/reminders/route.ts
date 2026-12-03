import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireStaffPermission } from '@/lib/auth/context';
import { processChannelOutboxBatch } from '@/modules/channels/outbox';
import { dispatchDueReminders } from '@/modules/insights/service';

async function isAuthorized(req: NextRequest): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization') || '';
  if (cronSecret) {
    const expected = `Bearer ${cronSecret}`;
    const a = Buffer.from(authHeader, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }

  try {
    await requireStaffPermission('canManageSettings');
    return true;
  } catch {
    return false;
  }
}

async function runBatch(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const [res, outbox] = await Promise.all([
    dispatchDueReminders(),
    processChannelOutboxBatch(25),
  ]);
  return NextResponse.json({
    ok: true,
    sentCount: res.sentCount,
    outbox,
  });
}

export async function POST(req: NextRequest) {
  return runBatch(req);
}

export async function GET(req: NextRequest) {
  return runBatch(req);
}
