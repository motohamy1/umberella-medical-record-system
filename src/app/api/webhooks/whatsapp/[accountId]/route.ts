import { NextRequest, NextResponse } from 'next/server';
import { requireDb } from '@/data/db';
import { decryptSecret } from '@/lib/crypto';
import { checkRateLimit } from '@/lib/rateLimit';
import { logger } from '@/lib/logger';
import { whatsappAdapter } from '@/modules/channels/whatsapp';
import { handleInboundMessage } from '@/modules/bot/service';

type Row = Record<string, unknown>;

async function loadWhatsAppAccount(accountId: string) {
  const db = requireDb() as unknown as {
    query: (text: string, params?: unknown[]) => Promise<Row[]>;
  };
  const rows = await db.query(
    `SELECT id, org_id, credentials_ref, webhook_secret, is_active
     FROM channel_accounts
     WHERE id = $1 AND channel = 'whatsapp' AND is_active = TRUE
     LIMIT 1`,
    [accountId]
  );
  return rows[0] || null;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ accountId: string }> }
) {
  const { accountId } = await context.params;
  const account = await loadWhatsAppAccount(accountId);
  if (!account) {
    return NextResponse.json({ error: 'Channel account not found' }, { status: 404 });
  }

  const verifyToken = account.webhook_secret as string;
  const challenge = whatsappAdapter.verifyChallenge(req.nextUrl.searchParams, verifyToken);
  if (!challenge) {
    return NextResponse.json({ error: 'Verification failed' }, { status: 403 });
  }
  return new NextResponse(challenge, { status: 200 });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ accountId: string }> }
) {
  const { accountId } = await context.params;
  const rl = await checkRateLimit({ key: `wh:wa:${accountId}`, limit: 120, windowSec: 60 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  const rawBody = await req.text();
  const account = await loadWhatsAppAccount(accountId);
  if (!account) {
    return NextResponse.json({ error: 'Channel account not found' }, { status: 404 });
  }

  const appSecret = process.env.META_APP_SECRET || (account.webhook_secret as string);
  if (!whatsappAdapter.verifyWebhook(req.headers, rawBody, appSecret)) {
    logger.warn('whatsapp_webhook_invalid_signature', { accountId });
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const normalized = whatsappAdapter.receive(payload);
  if (!normalized) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const credentials = decryptSecret(account.credentials_ref as string);
  if (normalized.audioMediaId) {
    const media = await whatsappAdapter.downloadMedia(normalized.audioMediaId, credentials);
    if (media) {
      normalized.audioBase64 = media.base64;
      normalized.audioMimeType = media.mimeType;
    }
  }
  const result = await handleInboundMessage(
    account.org_id as string,
    normalized,
    req.nextUrl.origin
  );

  if (result.reply) {
    const sendRes = await whatsappAdapter.send(normalized.externalChatId, result.reply, credentials);
    if (!sendRes.ok) {
      logger.error('whatsapp_send_failed', { accountId, error: sendRes.error });
    }
  }

  return NextResponse.json({
    ok: true,
    conversationId: result.conversationId,
    handedOff: result.handedOff,
  });
}
