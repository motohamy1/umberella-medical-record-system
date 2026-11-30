import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth/server';
import { dispatchDueReminders } from '@/modules/insights/service';

async function isAuthorized(req: NextRequest): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization') || '';
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return true;
  }
  const { data } = await auth.getSession();
  return Boolean(data?.user);
}

export async function POST(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const res = await dispatchDueReminders();
  return NextResponse.json({ ok: true, sentCount: res.sentCount });
}

export async function GET(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const res = await dispatchDueReminders();
  return NextResponse.json({ ok: true, sentCount: res.sentCount });
}
