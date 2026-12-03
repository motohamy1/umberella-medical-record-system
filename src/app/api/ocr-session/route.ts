import { NextRequest, NextResponse } from 'next/server';
import { getActiveStaffContext, type ActiveStaffContext } from '@/lib/auth/context';
import { getDb } from '@/data/db';
import { isR2Configured, uploadPrivateObject, getPresignedReadUrl } from '@/lib/storage';

async function resolveApiStaff(): Promise<
  { ok: true; ctx: ActiveStaffContext } | { ok: false; response: NextResponse }
> {
  try {
    const ctx = await getActiveStaffContext();
    return { ok: true, ctx };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'UNAUTHORIZED';
    if (msg === 'FORBIDDEN' || msg === 'NO_ORG_ACCESS') {
      return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    }
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
}

export async function GET(req: NextRequest) {
  const authRes = await resolveApiStaff();
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const sessionId = searchParams.get('session');
  if (!sessionId) {
    return NextResponse.json({ error: 'Missing session parameter' }, { status: 400 });
  }

  const db = getDb();
  if (!db) {
    return NextResponse.json({ ready: false });
  }

  const rows = (await db`
    SELECT ready, storage_key, image_data_uri, file_name
    FROM ocr_sessions
    WHERE session_id = ${sessionId}
      AND org_id = ${ctx.orgId}
      AND updated_at > NOW() - INTERVAL '1 hour'
    LIMIT 1
  `) as Array<{
    ready: boolean;
    storage_key: string | null;
    image_data_uri: string | null;
    file_name: string | null;
  }>;

  const session = rows[0];
  if (!session || !session.ready) {
    return NextResponse.json({ ready: false });
  }

  let imageUrl = session.image_data_uri;
  if (session.storage_key && isR2Configured()) {
    imageUrl = await getPresignedReadUrl(session.storage_key, 300);
  }

  return NextResponse.json({
    ready: true,
    imageDataUri: imageUrl,
    fileName: session.file_name,
  });
}

export async function POST(req: NextRequest) {
  const authRes = await resolveApiStaff();
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const { sessionId, imageDataUri, fileName } = body as {
      sessionId?: string;
      imageDataUri?: string;
      fileName?: string;
    };

    if (!sessionId || !imageDataUri) {
      return NextResponse.json({ error: 'Missing sessionId or imageDataUri' }, { status: 400 });
    }

    const db = getDb();
    if (!db) {
      return NextResponse.json({ error: 'Database unavailable' }, { status: 503 });
    }

    const orgId = ctx.orgId;
    const safeFileName = fileName || 'mobile_prescription_capture.jpg';
    let storageKey: string | null = null;
    let persistedDataUri: string | null = imageDataUri;

    if (isR2Configured() && imageDataUri.startsWith('data:')) {
      const match = imageDataUri.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        const contentType = match[1];
        const buffer = Buffer.from(match[2], 'base64');
        storageKey = `ocr/${orgId}/${sessionId}/${safeFileName}`;
        await uploadPrivateObject({ key: storageKey, body: buffer, contentType });
        persistedDataUri = null;
      }
    }

    await db`
      INSERT INTO ocr_sessions (session_id, org_id, ready, storage_key, image_data_uri, file_name, updated_at)
      VALUES (${sessionId}, ${orgId}, true, ${storageKey}, ${persistedDataUri}, ${safeFileName}, NOW())
      ON CONFLICT (session_id)
      DO UPDATE SET
        ready = EXCLUDED.ready,
        storage_key = EXCLUDED.storage_key,
        image_data_uri = EXCLUDED.image_data_uri,
        file_name = EXCLUDED.file_name,
        updated_at = NOW()
    `;

    await db`DELETE FROM ocr_sessions WHERE updated_at < NOW() - INTERVAL '1 hour'`;

    return NextResponse.json({ success: true, sessionId });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to save session';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
